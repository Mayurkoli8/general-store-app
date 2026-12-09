import {
  ENTITIES,
  allColumns,
  canTransition,
  checkColumns,
  detectFieldConflicts,
  rowToWire,
  sameValue,
  type ColSpec,
  type EntityDef,
  type FieldMeta,
  type OpResult,
  type PullChange,
  type PullResponse,
  type Row,
  type SyncOp,
  uuidv7,
} from '@mm/core';
import type { Db } from './db/db';

export interface AuthContext {
  userId: string;
  businessId: string;
  deviceId: string;
  permissions: ReadonlySet<string>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function defFor(entity: string): EntityDef | undefined {
  return (ENTITIES as Record<string, EntityDef>)[entity];
}

/** SQL value for a column: JSON is stringified and cast, everything else passes through. */
function sqlParam(spec: ColSpec | undefined, v: unknown): { value: unknown; cast: string } {
  if (v === undefined || v === null) return { value: null, cast: '' };
  if (spec?.type === 'json') return { value: JSON.stringify(v), cast: '::jsonb' };
  if (spec?.type === 'bool') return { value: !!v, cast: '' };
  return { value: v, cast: '' };
}

export async function insertRow(q: Db, def: EntityDef, row: Row): Promise<void> {
  const cols = { ...allColumns(def), ...(def.serverColumns ?? {}) };
  const names = Object.keys(row).filter((k) => k in cols && !(row[k] == null && cols[k].default !== undefined));
  const params = names.map((n) => sqlParam(cols[n], row[n]));
  await q.query(
    `INSERT INTO ${def.table} (${names.map((n) => `"${n}"`).join(', ')}) VALUES (${params.map((p, i) => `$${i + 1}${p.cast}`).join(', ')})`,
    params.map((p) => p.value),
  );
}

export async function updateRow(q: Db, def: EntityDef, id: string, businessId: string, changes: Row): Promise<void> {
  const cols = { ...allColumns(def), ...(def.serverColumns ?? {}) };
  const names = Object.keys(changes).filter((k) => k in cols);
  if (names.length === 0) return;
  const params = names.map((n) => sqlParam(cols[n], changes[n]));
  await q.query(
    `UPDATE ${def.table} SET ${names.map((n, i) => `"${n}" = $${i + 1}${params[i].cast}`).join(', ')} WHERE id = $${names.length + 1} AND business_id = $${names.length + 2}`,
    [...params.map((p) => p.value), id, businessId],
  );
}

export async function feed(q: Db, businessId: string, entity: string, entityId: string): Promise<number> {
  const r = await q.query<{ seq: number | string }>(
    'INSERT INTO change_feed (business_id, entity, entity_id) VALUES ($1, $2, $3) RETURNING seq',
    [businessId, entity, entityId],
  );
  return Number(r[0].seq);
}

async function loadRow(q: Db, def: EntityDef, id: string, lock = false): Promise<Row | undefined> {
  const r = await q.query<Row>(`SELECT * FROM ${def.table} WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id]);
  return r[0];
}

/** Wire form of a stored row (server-only columns removed). */
export function publicRow(def: EntityDef, row: Row): Row {
  return rowToWire(def, row);
}

class Reject extends Error {
  constructor(
    msg: string,
    readonly row?: Row | null,
  ) {
    super(msg);
  }
}

function allowed(perms: ReadonlySet<string>, required: readonly string[] | undefined): boolean {
  if (!required || required.length === 0) return true;
  return required.some((p) => perms.has(p));
}

/** Apply one op inside a transaction. Throws Reject for business-rule refusals. */
async function applyOp(q: Db, ctx: AuthContext, op: SyncOp): Promise<OpResult> {
  const def = defFor(op.entity);
  if (!def) throw new Reject(`Unknown data type "${op.entity}"`);
  if (def.serverOnly) throw new Reject(`${op.entity} can only be changed through the app's online screens`);
  if (!UUID_RE.test(op.entityId)) throw new Reject('Invalid record id');

  // Only the entity's own columns can be written; meta columns come from the authenticated context.
  const payload: Row = {};
  for (const k of Object.keys(def.columns)) if (k in op.payload) payload[k] = op.payload[k];

  const existing = await loadRow(q, def, op.entityId, true);
  if (existing && existing.business_id !== ctx.businessId) {
    // Never reveal or touch another tenant's data.
    throw new Reject('Record not found', null);
  }
  const nowIso = new Date().toISOString();
  const meta = { id: op.entityId, business_id: ctx.businessId, created_at: op.createdAt || nowIso, created_by: ctx.userId, device_id: ctx.deviceId };

  if (def.kind === 'append') {
    if (existing) return { opId: op.opId, status: 'acked' }; // facts are immutable; a replay is a no-op
    if (!allowed(ctx.permissions, def.createPerm)) throw new Reject(`You do not have permission to add ${def.table.replace(/_/g, ' ')}`, null);
    const problem = checkColumns(def, payload, true) ?? def.validate?.(payload, null, ctx.permissions) ?? null;
    if (problem) throw new Reject(problem, null);
    await insertRow(q, def, { ...payload, ...meta });
    const seq = await feed(q, ctx.businessId, op.entity, op.entityId);
    return { opId: op.opId, status: 'acked', seq };
  }

  // ── mutable ──
  if (!existing) {
    if (!allowed(ctx.permissions, def.createPerm)) throw new Reject(`You do not have permission to create ${def.table.replace(/_/g, ' ')}`, null);
    const problem = checkColumns(def, payload, true) ?? def.validate?.(payload, null, ctx.permissions) ?? null;
    if (problem) throw new Reject(problem, null);
    const fieldMeta: FieldMeta = {};
    for (const k of Object.keys(payload)) fieldMeta[k] = [1, ctx.deviceId];
    await insertRow(q, def, { ...payload, ...meta, version: 1, field_meta: fieldMeta, updated_at: nowIso, updated_by: ctx.userId });
    const seq = await feed(q, ctx.businessId, op.entity, op.entityId);
    return { opId: op.opId, status: 'acked', version: 1, seq };
  }

  const stored = publicRow(def, existing);
  if (!allowed(ctx.permissions, def.updatePerm)) throw new Reject(`You do not have permission to change ${def.table.replace(/_/g, ' ')}`, stored);
  if (def.frozenWhen && stored[def.frozenWhen] != null) {
    // Replays of the op that finalized it are fine; anything else is refused.
    const changesSomething = Object.entries(payload).some(([k, v]) => !sameValue(stored[k], v));
    if (changesSomething) throw new Reject('This record is finalized. Use a correction instead.', stored);
    return { opId: op.opId, status: 'acked', version: Number(stored.version) };
  }
  const fieldMeta = (stored.field_meta as FieldMeta | null) ?? {};
  const conflicts = detectFieldConflicts(stored, fieldMeta, payload, op.baseVersion, ctx.deviceId);
  if (def.machine && conflicts.includes('status')) {
    // Workflow documents must not be half-applied: someone else already moved this record on.
    throw new Reject(`Someone else already changed this to ${String(stored.status)}. Your change was not applied.`, stored);
  }
  const apply: Row = {};
  for (const [k, v] of Object.entries(payload)) if (!conflicts.includes(k) && !sameValue(stored[k], v)) apply[k] = v;

  if (def.machine && 'status' in apply && !canTransition(def.machine, String(stored.status), String(apply.status))) {
    throw new Reject(`Status cannot change from ${String(stored.status)} to ${String(apply.status)} (someone else already changed it)`, stored);
  }
  const next = { ...stored, ...apply };
  const problem = checkColumns(def, next, false) ?? def.validate?.(next, stored, ctx.permissions) ?? null;
  if (problem) throw new Reject(problem, stored);

  const version = Number(stored.version ?? 0) + (Object.keys(apply).length > 0 ? 1 : 0);
  if (Object.keys(apply).length > 0) {
    const newMeta: FieldMeta = { ...fieldMeta };
    for (const k of Object.keys(apply)) newMeta[k] = [version, ctx.deviceId];
    await updateRow(q, def, op.entityId, ctx.businessId, { ...apply, version, field_meta: newMeta, updated_at: nowIso, updated_by: ctx.userId });
  }
  for (const field of conflicts) {
    const conflictId = uuidv7();
    await insertRow(q, ENTITIES.sync_conflicts, {
      id: conflictId,
      business_id: ctx.businessId,
      created_at: nowIso,
      created_by: ctx.userId,
      device_id: ctx.deviceId,
      version: 1,
      field_meta: {},
      entity: op.entity,
      entity_id: op.entityId,
      field,
      server_value: stored[field] ?? null,
      client_value: payload[field] ?? null,
      client_op_id: op.opId,
      client_user_id: ctx.userId,
      status: 'OPEN',
    });
    await feed(q, ctx.businessId, 'sync_conflicts', conflictId);
  }
  const seq = Object.keys(apply).length > 0 ? await feed(q, ctx.businessId, op.entity, op.entityId) : undefined;
  if (conflicts.length > 0) {
    const after = await loadRow(q, def, op.entityId);
    return { opId: op.opId, status: 'conflict', version, seq, conflictFields: conflicts, row: publicRow(def, after!) };
  }
  return { opId: op.opId, status: 'acked', version, seq };
}

/**
 * Process a push batch. Each op runs in its own transaction and is recorded in processed_ops,
 * so a retried batch returns the original results and never applies anything twice.
 */
export async function processPush(db: Db, ctx: AuthContext, ops: SyncOp[]): Promise<OpResult[]> {
  const results: OpResult[] = [];
  for (const op of ops) {
    if (!op || typeof op.opId !== 'string' || !UUID_RE.test(op.opId)) {
      results.push({ opId: String(op?.opId), status: 'rejected', error: 'Invalid operation id' });
      continue;
    }
    const prior = await db.query<{ result: OpResult; business_id: string }>('SELECT result, business_id FROM processed_ops WHERE op_id = $1', [op.opId]);
    if (prior[0]) {
      results.push(prior[0].business_id === ctx.businessId ? prior[0].result : { opId: op.opId, status: 'rejected', error: 'Invalid operation id' });
      continue;
    }
    let result: OpResult;
    try {
      result = await db.tx(
        async (q) => {
          const r = await applyOp(q, ctx, op);
          await q.query('INSERT INTO processed_ops (op_id, business_id, device_id, result) VALUES ($1, $2, $3, $4::jsonb)', [
            op.opId,
            ctx.businessId,
            ctx.deviceId,
            JSON.stringify(r),
          ]);
          return r;
        },
        { businessId: ctx.businessId },
      );
    } catch (e) {
      const def = defFor(op.entity);
      let row: Row | null | undefined;
      if (e instanceof Reject) row = e.row;
      else if (def && UUID_RE.test(op.entityId)) {
        const r = await loadRow(db, def, op.entityId).catch(() => undefined);
        row = r && r.business_id === ctx.businessId ? publicRow(def, r) : null;
      }
      const msg = e instanceof Reject ? e.message : friendlyDbError(e);
      result = { opId: op.opId, status: 'rejected', error: msg, ...(row !== undefined ? { row } : {}) };
      await db
        .query('INSERT INTO processed_ops (op_id, business_id, device_id, result) VALUES ($1, $2, $3, $4::jsonb) ON CONFLICT DO NOTHING', [
          op.opId,
          ctx.businessId,
          ctx.deviceId,
          JSON.stringify(result),
        ])
        .catch(() => undefined);
    }
    results.push(result);
  }
  await db.query('UPDATE devices SET last_seen_at = now() WHERE id = $1', [ctx.deviceId]);
  return results;
}

function friendlyDbError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/unique|duplicate key/i.test(msg)) return 'This value is already used by another record (for example a barcode or SKU).';
  if (/foreign key/i.test(msg)) return 'A related record is missing on the server.';
  return 'The server could not save this change.';
}

/**
 * Row-level scope (PRD §3): delivery-only staff receive just their own trips and the orders/bills on them;
 * sales reps without orders.view_all receive just the orders they collected. Everyone else sees all rows
 * their permissions allow. Evaluated at pull time against current rows, so newly assigned work arrives
 * as soon as it changes.
 */
function rowScope(entity: string, ctx: AuthContext): string | null {
  const p = ctx.permissions;
  const driverOnly = p.has('delivery.execute') && !p.has('delivery.plan') && !p.has('orders.view_all');
  const repOnly = !driverOnly && !p.has('orders.view_all') && p.has('orders.create');
  const myTrips = `SELECT id FROM delivery_trips WHERE business_id = $1 AND driver_user_id = $3`;
  if (driverOnly) {
    switch (entity) {
      case 'delivery_trips':
        return `driver_user_id = $3`;
      case 'delivery_bills':
      case 'trip_loading':
        return `trip_id IN (${myTrips})`;
      case 'sales_orders':
        return `trip_id IN (${myTrips})`;
      case 'order_events':
        return `order_id IN (SELECT id FROM sales_orders WHERE business_id = $1 AND trip_id IN (${myTrips}))`;
    }
  }
  if (repOnly) {
    switch (entity) {
      case 'sales_orders':
        return `rep_user_id = $3`;
      case 'order_events':
        return `order_id IN (SELECT id FROM sales_orders WHERE business_id = $1 AND rep_user_id = $3)`;
      case 'delivery_trips':
      case 'delivery_bills':
      case 'trip_loading':
        return 'false';
    }
  }
  return null;
}

/** Changes after `since`, latest state of each row, filtered by what this member may read. */
export async function processPull(db: Db, ctx: AuthContext, since: number, limit: number): Promise<PullResponse> {
  const feedRows = await db.query<{ seq: number | string; entity: string; entity_id: string }>(
    'SELECT seq, entity, entity_id FROM change_feed WHERE business_id = $1 AND seq > $2 ORDER BY seq LIMIT $3',
    [ctx.businessId, since, limit],
  );
  const lastSeq = new Map<string, { seq: number; entity: string; id: string }>();
  for (const f of feedRows) {
    const def = defFor(f.entity);
    if (!def || !allowed(ctx.permissions, def.readPerm)) continue;
    lastSeq.set(`${f.entity}|${f.entity_id}`, { seq: Number(f.seq), entity: f.entity, id: f.entity_id });
  }
  const byEntity = new Map<string, string[]>();
  for (const v of lastSeq.values()) byEntity.set(v.entity, [...(byEntity.get(v.entity) ?? []), v.id]);
  const changes: PullChange[] = [];
  for (const [entity, ids] of byEntity) {
    const def = defFor(entity)!;
    const scope = rowScope(entity, ctx);
    const rows = scope
      ? await db.query<Row>(`SELECT * FROM ${def.table} WHERE business_id = $1 AND id = ANY($2::uuid[]) AND (${scope})`, [ctx.businessId, ids, ctx.userId])
      : await db.query<Row>(`SELECT * FROM ${def.table} WHERE business_id = $1 AND id = ANY($2::uuid[])`, [ctx.businessId, ids]);
    for (const r of rows) {
      changes.push({ seq: lastSeq.get(`${entity}|${String(r.id)}`)!.seq, entity, row: publicRow(def, r) });
    }
  }
  changes.sort((a, b) => a.seq - b.seq);
  const nextSince = feedRows.length > 0 ? Number(feedRows[feedRows.length - 1].seq) : since;
  return { changes, nextSince, hasMore: feedRows.length === limit, serverTime: new Date().toISOString() };
}
