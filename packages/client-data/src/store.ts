import {
  canTransition,
  checkColumns,
  docNumber,
  entityDef,
  uuidv7,
  type ColSpec,
  type EntityDef,
  type Permission,
  type Row,
} from '@mm/core';
import type { SqlDriver } from './driver';
import { decodeRow, encodeValue, putRow } from './schema';

export interface Session {
  businessId: string;
  userId: string;
  deviceId: string;
  /** Short code issued by the server at device registration, used in document numbers. */
  deviceCode: string;
  permissions: ReadonlySet<string>;
  userName?: string;
}

export class PermissionError extends Error {}
export class ValidationError extends Error {}

export interface StoreOptions {
  now?: () => Date;
}

/** Local database + current session. All repositories take one of these. */
export class LocalStore {
  readonly now: () => Date;
  constructor(
    readonly db: SqlDriver,
    readonly session: Session,
    opts: StoreOptions = {},
  ) {
    this.now = opts.now ?? (() => new Date());
  }

  can(p: Permission): boolean {
    return this.session.permissions.has(p);
  }

  require(p: Permission): void {
    if (!this.can(p)) throw new PermissionError(`You do not have permission (${p})`);
  }

  /** Run a write command atomically: domain rows, facts, audit and outbox commit together. */
  async write<T>(fn: (w: Writer) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) => fn(new Writer(tx, this)));
  }

  async getRow<T = Row>(entity: string, id: string): Promise<T | undefined> {
    const def = entityDef(entity);
    const r = await this.db.get(`SELECT * FROM ${def.table} WHERE id = ?`, [id]);
    return r ? (decodeRow(def, r) as T) : undefined;
  }

  async getState(key: string): Promise<string | null> {
    const r = await this.db.get<{ value: string }>('SELECT value FROM sync_state WHERE key = ?', [key]);
    return r?.value ?? null;
  }

  async setState(key: string, value: string): Promise<void> {
    await this.db.run('INSERT OR REPLACE INTO sync_state (key, value) VALUES (?, ?)', [key, value]);
  }
}

/** Write helper bound to one transaction. Every write also appends an outbox op. */
export class Writer {
  constructor(
    readonly tx: SqlDriver,
    readonly store: LocalStore,
  ) {}

  get session(): Session {
    return this.store.session;
  }

  nowIso(): string {
    return this.store.now().toISOString();
  }

  private checkPerm(perms: readonly Permission[] | undefined, what: string): void {
    if (!perms || perms.length === 0) return;
    if (!perms.some((p) => this.session.permissions.has(p))) {
      throw new PermissionError(`You do not have permission to ${what}`);
    }
  }

  private async enqueue(entity: string, entityId: string, kind: 'insert' | 'upsert', payload: Row, baseVersion: number) {
    await this.tx.run(
      `INSERT INTO sync_ops (op_id, entity, entity_id, kind, payload, base_version, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
      [uuidv7(), entity, entityId, kind, JSON.stringify(payload), baseVersion, this.nowIso()],
    );
  }

  private ownColumns(def: EntityDef, row: Row): Row {
    const out: Row = {};
    for (const k of Object.keys(def.columns)) if (row[k] !== undefined) out[k] = row[k];
    return out;
  }

  private withDefaults(def: EntityDef, row: Row): Row {
    const out: Row = { ...row };
    for (const [k, spec] of Object.entries(def.columns)) {
      if (out[k] === undefined && spec.default !== undefined) out[k] = spec.default;
    }
    return out;
  }

  private meta(id: string): Row {
    return {
      id,
      business_id: this.session.businessId,
      created_at: this.nowIso(),
      created_by: this.session.userId,
      device_id: this.session.deviceId,
    };
  }

  /** Append an immutable fact (stock movement, payment, ledger entry, audit row…). */
  async insert(entity: string, row: Row): Promise<string> {
    const def = entityDef(entity);
    if (def.kind !== 'append') throw new Error(`${entity} is not append-only; use create()`);
    if (def.serverOnly) throw new PermissionError(`${entity} can only be changed online`);
    this.checkPerm(def.createPerm, `add ${def.table.replace(/_/g, ' ')}`);
    const id = (row.id as string) ?? uuidv7();
    const own = this.withDefaults(def, this.ownColumns(def, row));
    const problem = checkColumns(def, own, true) ?? def.validate?.(own, null, this.session.permissions) ?? null;
    if (problem) throw new ValidationError(problem);
    await putRow(this.tx, def, { ...own, ...this.meta(id) });
    await this.enqueue(entity, id, 'insert', own, 0);
    return id;
  }

  /** Create a new mutable record (product, retailer, order…). */
  async create(entity: string, row: Row): Promise<string> {
    const def = entityDef(entity);
    if (def.kind !== 'mutable') throw new Error(`${entity} is append-only; use insert()`);
    if (def.serverOnly) throw new PermissionError(`${entity} can only be changed online`);
    this.checkPerm(def.createPerm, `create ${def.table.replace(/_/g, ' ')}`);
    const id = (row.id as string) ?? uuidv7();
    const own = this.withDefaults(def, this.ownColumns(def, row));
    const problem = checkColumns(def, own, true) ?? def.validate?.(own, null, this.session.permissions) ?? null;
    if (problem) throw new ValidationError(problem);
    await putRow(this.tx, def, { ...own, ...this.meta(id), version: 0, field_meta: {}, updated_at: this.nowIso(), updated_by: this.session.userId });
    await this.enqueue(entity, id, 'upsert', own, 0);
    return id;
  }

  /** Change fields of a mutable record. Only changed fields are sent, so other fields never conflict. */
  async update(entity: string, id: string, changes: Row): Promise<Row> {
    const def = entityDef(entity);
    if (def.kind !== 'mutable') throw new Error(`${entity} is append-only; use a reversal`);
    if (def.serverOnly) throw new PermissionError(`${entity} can only be changed online`);
    const raw = await this.tx.get(`SELECT * FROM ${def.table} WHERE id = ?`, [id]);
    if (!raw) throw new ValidationError(`${entity} ${id} not found`);
    const prev = decodeRow(def, raw);
    if (def.frozenWhen && prev[def.frozenWhen] != null) {
      throw new ValidationError('This record is finalized and cannot be changed. Use a correction instead.');
    }
    const changed: Row = {};
    for (const [k, v] of Object.entries(this.ownColumns(def, changes))) {
      if (JSON.stringify(prev[k] ?? null) !== JSON.stringify(v ?? null)) changed[k] = v;
    }
    if (Object.keys(changed).length === 0) return prev;
    this.checkPerm(def.updatePerm, `change ${def.table.replace(/_/g, ' ')}`);
    const next = { ...prev, ...changed };
    if (def.machine && 'status' in changed && !canTransition(def.machine, String(prev.status), String(changed.status))) {
      throw new ValidationError(`Cannot change status from ${String(prev.status)} to ${String(changed.status)}`);
    }
    const problem = checkColumns(def, next, false) ?? def.validate?.(next, prev, this.session.permissions) ?? null;
    if (problem) throw new ValidationError(problem);
    const sets: Row = { ...changed, updated_at: this.nowIso(), updated_by: this.session.userId };
    const cols: Record<string, ColSpec> = { ...def.columns, updated_at: { type: 'ts' }, updated_by: { type: 'uuid' } };
    const names = Object.keys(sets);
    await this.tx.run(
      `UPDATE ${def.table} SET ${names.map((n) => `"${n}" = ?`).join(', ')} WHERE id = ?`,
      [...names.map((n) => encodeValue(cols[n], sets[n])), id],
    );
    await this.enqueue(entity, id, 'upsert', changed, Number(prev.version ?? 0));
    return next;
  }

  async audit(action: string, entity: string | null, entityId: string | null, data: { before?: unknown; after?: unknown; reason?: string } = {}) {
    await this.insert('audit_log', {
      action,
      entity,
      entity_id: entityId,
      before: data.before ?? null,
      after: data.after ?? null,
      reason: data.reason ?? null,
    });
  }

  /** Next device-scoped document number, e.g. ORD-K3-00042. Counter lives in sync_state. */
  async nextNumber(prefix: string): Promise<string> {
    const key = `counter:${prefix}`;
    const r = await this.tx.get<{ value: string }>('SELECT value FROM sync_state WHERE key = ?', [key]);
    const n = (r ? Number(r.value) : 0) + 1;
    await this.tx.run('INSERT OR REPLACE INTO sync_state (key, value) VALUES (?, ?)', [key, String(n)]);
    return docNumber(prefix, this.session.deviceCode, n);
  }
}
