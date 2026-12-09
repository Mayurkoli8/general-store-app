import {
  PULL_PAGE_SIZE,
  PUSH_BATCH_SIZE,
  backoffMs,
  entityDef,
  type OpResult,
  type PullResponse,
  type PushRequest,
  type PushResponse,
  type Row,
  type SyncOp,
} from '@mm/core';
import type { SqlDriver } from './driver';
import { encodeValue, putRow } from './schema';

export interface SyncTransport {
  push(req: PushRequest): Promise<PushResponse>;
  pull(since: number, limit: number): Promise<PullResponse>;
}

/** Thrown by transports when the device is offline or the server is unreachable. */
export class OfflineError extends Error {}

export type SyncPhase = 'idle' | 'syncing' | 'offline' | 'error';

export interface SyncStatus {
  phase: SyncPhase;
  pending: number;
  rejected: number;
  conflicts: number;
  lastSyncAt: string | null;
  lastError: string | null;
  nextRetryAt: string | null;
}

interface OpRow {
  seq: number;
  op_id: string;
  entity: string;
  entity_id: string;
  kind: 'insert' | 'upsert';
  payload: string;
  base_version: number;
  created_at: string;
}

/**
 * Device sync engine (docs/01-ARCHITECTURE.md §6).
 * push: send outbox ops in order; server is idempotent on op_id, so retries never duplicate.
 * pull: fetch changes after our cursor, upsert locally, re-apply our still-pending edits on top.
 */
export class SyncClient {
  private running: Promise<SyncStatus> | null = null;
  private listeners = new Set<(s: SyncStatus) => void>();
  private phase: SyncPhase = 'idle';
  private lastError: string | null = null;
  private failures = 0;
  private nextRetryAt: number | null = null;
  /** Rows pushed + pulled by the last successful run (0 = nothing changed; screens need not refresh). */
  lastChanges = 0;

  constructor(
    private readonly db: SqlDriver,
    private readonly transport: SyncTransport,
    private readonly opts: { deviceId: string; now?: () => Date },
  ) {}

  private now() {
    return this.opts.now ? this.opts.now() : new Date();
  }

  subscribe(fn: (s: SyncStatus) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private async emit() {
    const s = await this.status();
    for (const l of this.listeners) l(s);
  }

  async status(): Promise<SyncStatus> {
    const counts = await this.db.all<{ status: string; n: number }>(
      `SELECT status, COUNT(*) AS n FROM sync_ops WHERE status IN ('pending','sent','rejected','conflict') GROUP BY status`,
    );
    const c = Object.fromEntries(counts.map((r) => [r.status, r.n]));
    const last = await this.db.get<{ value: string }>(`SELECT value FROM sync_state WHERE key = 'last_sync_at'`);
    const openConflicts = await this.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM sync_conflicts WHERE status = 'OPEN'`);
    return {
      phase: this.phase,
      pending: (c.pending ?? 0) + (c.sent ?? 0),
      rejected: c.rejected ?? 0,
      conflicts: (openConflicts?.n ?? 0) + (c.conflict ?? 0),
      lastSyncAt: last?.value ?? null,
      lastError: this.lastError,
      nextRetryAt: this.nextRetryAt ? new Date(this.nextRetryAt).toISOString() : null,
    };
  }

  /** Whether a background trigger should sync now (respects backoff after failures). */
  shouldRetryNow(): boolean {
    return this.nextRetryAt == null || this.now().getTime() >= this.nextRetryAt;
  }

  /** Push then pull. Concurrent calls share one run. Never throws: errors are reported in the status. */
  sync(): Promise<SyncStatus> {
    if (!this.running) {
      this.running = this.run().finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async run(): Promise<SyncStatus> {
    this.phase = 'syncing';
    await this.emit();
    try {
      const pushed = await this.push();
      const pulled = await this.pull();
      this.lastChanges = pushed.acked + pushed.conflicts + pushed.rejected + pulled;
      await this.db.run(`INSERT OR REPLACE INTO sync_state (key, value) VALUES ('last_sync_at', ?)`, [this.now().toISOString()]);
      await this.prune();
      this.phase = 'idle';
      this.lastError = null;
      this.failures = 0;
      this.nextRetryAt = null;
    } catch (e) {
      this.phase = e instanceof OfflineError ? 'offline' : 'error';
      this.lastError = e instanceof Error ? e.message : String(e);
      this.nextRetryAt = this.now().getTime() + backoffMs(this.failures++);
    }
    await this.emit();
    return this.status();
  }

  async push(): Promise<{ acked: number; conflicts: number; rejected: number }> {
    const totals = { acked: 0, conflicts: 0, rejected: 0 };
    for (;;) {
      const ops = await this.db.all<OpRow>(
        `SELECT seq, op_id, entity, entity_id, kind, payload, base_version, created_at FROM sync_ops
          WHERE status IN ('pending','sent') ORDER BY seq LIMIT ?`,
        [PUSH_BATCH_SIZE],
      );
      if (ops.length === 0) return totals;
      await this.db.run(
        `UPDATE sync_ops SET status = 'sent', attempts = attempts + 1 WHERE seq IN (${ops.map(() => '?').join(',')})`,
        ops.map((o) => o.seq),
      );
      const wire: SyncOp[] = ops.map((o) => ({
        opId: o.op_id,
        entity: o.entity,
        entityId: o.entity_id,
        kind: o.kind,
        payload: JSON.parse(o.payload),
        baseVersion: o.base_version,
        createdAt: o.created_at,
      }));
      let res: PushResponse;
      try {
        res = await this.transport.push({ deviceId: this.opts.deviceId, ops: wire });
      } catch (e) {
        await this.db.run(
          `UPDATE sync_ops SET last_error = ? WHERE seq IN (${ops.map(() => '?').join(',')})`,
          [e instanceof Error ? e.message : String(e), ...ops.map((o) => o.seq)],
        );
        throw e;
      }
      const byOp = new Map(ops.map((o) => [o.op_id, o]));
      await this.db.transaction(async (tx) => {
        for (const r of res.results) {
          const op = byOp.get(r.opId);
          if (!op) continue;
          await this.applyResult(tx, op, r);
          if (r.status === 'acked') totals.acked++;
          else if (r.status === 'conflict') totals.conflicts++;
          else totals.rejected++;
        }
      });
      if (res.results.length < ops.length) throw new Error('Server did not answer every change; will retry');
    }
  }

  private async applyResult(tx: SqlDriver, op: OpRow, r: OpResult) {
    const nowIso = this.now().toISOString();
    if (r.status === 'acked') {
      await tx.run(`UPDATE sync_ops SET status = 'acked', acked_at = ?, last_error = NULL WHERE op_id = ?`, [nowIso, op.op_id]);
      if (r.version != null) {
        const def = entityDef(op.entity);
        if (def.kind === 'mutable') {
          await tx.run(`UPDATE ${def.table} SET version = MAX(COALESCE(version, 0), ?) WHERE id = ?`, [r.version, op.entity_id]);
        }
      }
      return;
    }
    await tx.run(`UPDATE sync_ops SET status = ?, acked_at = ?, last_error = ?, conflict_fields = ? WHERE op_id = ?`, [
      r.status,
      nowIso,
      r.error ?? null,
      r.conflictFields ? JSON.stringify(r.conflictFields) : null,
      op.op_id,
    ]);
    // Bring the local row back in line with the server's truth.
    const def = entityDef(op.entity);
    if (r.row) await putRow(tx, def, r.row);
    else if (r.status === 'rejected' && r.row === null) await tx.run(`DELETE FROM ${def.table} WHERE id = ?`, [op.entity_id]);
  }

  async pull(): Promise<number> {
    let applied = 0;
    for (;;) {
      const cur = await this.db.get<{ value: string }>(`SELECT value FROM sync_state WHERE key = 'cursor'`);
      const since = cur ? Number(cur.value) : 0;
      const res = await this.transport.pull(since, PULL_PAGE_SIZE);
      await this.db.transaction(async (tx) => {
        for (const ch of res.changes) {
          const def = entityDef(ch.entity);
          await putRow(tx, def, ch.row);
          if (def.kind === 'mutable') await rebase(tx, ch.entity, String(ch.row.id));
        }
        await tx.run(`INSERT OR REPLACE INTO sync_state (key, value) VALUES ('cursor', ?)`, [String(res.nextSince)]);
        await tx.run(`INSERT OR REPLACE INTO sync_state (key, value) VALUES ('server_time', ?)`, [res.serverTime]);
      });
      applied += res.changes.length;
      if (!res.hasMore) return applied;
    }
  }

  /** Keep acknowledged ops for a week (handy for support), then drop them. */
  private async prune() {
    const cutoff = new Date(this.now().getTime() - 7 * 86400_000).toISOString();
    await this.db.run(`DELETE FROM sync_ops WHERE status = 'acked' AND acked_at < ?`, [cutoff]);
  }

  /** Ops the server refused, for the "Sync problems" screen. */
  async problems() {
    return this.db.all<{ op_id: string; entity: string; entity_id: string; status: string; last_error: string | null; created_at: string; payload: string }>(
      `SELECT op_id, entity, entity_id, status, last_error, created_at, payload FROM sync_ops WHERE status IN ('rejected','conflict') ORDER BY seq DESC LIMIT 100`,
    );
  }

  async dismissProblem(opId: string) {
    await this.db.run(`UPDATE sync_ops SET status = 'acked' WHERE op_id = ?`, [opId]);
  }
}

/** Re-apply this device's not-yet-acknowledged edits on top of a freshly pulled row. */
async function rebase(tx: SqlDriver, entity: string, entityId: string) {
  const pending = await tx.all<{ payload: string }>(
    `SELECT payload FROM sync_ops WHERE entity_id = ? AND kind = 'upsert' AND status IN ('pending','sent') ORDER BY seq`,
    [entityId],
  );
  if (pending.length === 0) return;
  const def = entityDef(entity);
  const merged: Row = {};
  for (const p of pending) Object.assign(merged, JSON.parse(p.payload));
  const names = Object.keys(merged).filter((k) => k in def.columns);
  if (names.length === 0) return;
  await tx.run(
    `UPDATE ${def.table} SET ${names.map((n) => `"${n}" = ?`).join(', ')} WHERE id = ?`,
    [...names.map((n) => encodeValue(def.columns[n], merged[n])), entityId],
  );
}
