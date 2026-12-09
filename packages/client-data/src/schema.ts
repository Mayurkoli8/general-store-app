import { allColumns, ENTITIES, type ColSpec, type EntityDef } from '@mm/core';
import type { SqlDriver, SqlValue } from './driver';

/** Device schema = every registry entity (without FKs) + local-only sync tables. */

function sqliteType(spec: ColSpec): string {
  switch (spec.type) {
    case 'int':
    case 'bool':
      return 'INTEGER';
    case 'real':
      return 'REAL';
    default:
      return 'TEXT';
  }
}

export function entityDDL(def: EntityDef): string[] {
  const cols = Object.entries(allColumns(def)).map(([name, spec]) => {
    let d = `"${name}" ${sqliteType(spec)}`;
    if (name === 'id') d += ' PRIMARY KEY NOT NULL';
    else if (spec.default !== undefined) {
      const v = typeof spec.default === 'boolean' ? (spec.default ? 1 : 0) : typeof spec.default === 'number' ? spec.default : `'${spec.default}'`;
      d += ` DEFAULT ${v}`;
    }
    return d;
  });
  const out = [`CREATE TABLE IF NOT EXISTS ${def.table} (${cols.join(', ')})`];
  for (const idx of def.indexes ?? []) {
    out.push(`CREATE INDEX IF NOT EXISTS ix_${def.table}_${idx.join('_')} ON ${def.table} (${idx.join(', ')})`);
  }
  return out;
}

const LOCAL_DDL = [
  `CREATE TABLE IF NOT EXISTS sync_ops (
     seq INTEGER PRIMARY KEY AUTOINCREMENT,
     op_id TEXT NOT NULL UNIQUE,
     entity TEXT NOT NULL,
     entity_id TEXT NOT NULL,
     kind TEXT NOT NULL,
     payload TEXT NOT NULL,
     base_version INTEGER NOT NULL DEFAULT 0,
     status TEXT NOT NULL DEFAULT 'pending',
     attempts INTEGER NOT NULL DEFAULT 0,
     last_error TEXT,
     conflict_fields TEXT,
     created_at TEXT NOT NULL,
     acked_at TEXT
   )`,
  `CREATE INDEX IF NOT EXISTS ix_sync_ops_status ON sync_ops (status, seq)`,
  `CREATE INDEX IF NOT EXISTS ix_sync_ops_entity ON sync_ops (entity_id, status)`,
  `CREATE TABLE IF NOT EXISTS sync_state (key TEXT PRIMARY KEY NOT NULL, value TEXT)`,
];

export const SCHEMA_VERSION = 1;

export async function migrate(db: SqlDriver): Promise<void> {
  await db.exec('PRAGMA journal_mode = WAL');
  const row = await db.get<{ user_version: number }>('PRAGMA user_version');
  const current = row?.user_version ?? 0;
  if (current >= SCHEMA_VERSION) return;
  await db.transaction(async (tx) => {
    for (const def of Object.values(ENTITIES) as EntityDef[]) {
      for (const stmt of entityDDL(def)) await tx.exec(stmt);
    }
    for (const stmt of LOCAL_DDL) await tx.exec(stmt);
    await tx.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  });
}

// ───────── row codec: wire (JSON) ⇄ SQLite ─────────

export function encodeValue(spec: ColSpec | undefined, v: unknown): SqlValue {
  if (v === undefined || v === null) return null;
  if (!spec) return typeof v === 'object' ? JSON.stringify(v) : (v as SqlValue);
  switch (spec.type) {
    case 'json':
      return JSON.stringify(v);
    case 'bool':
      return v ? 1 : 0;
    case 'int':
    case 'real':
      return Number(v);
    default:
      return String(v);
  }
}

export function decodeRow(def: EntityDef, row: Record<string, unknown>): Record<string, unknown> {
  const cols = allColumns(def);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    const spec = cols[k];
    if (v === null || v === undefined || !spec) out[k] = v ?? null;
    else if (spec.type === 'json') out[k] = typeof v === 'string' ? JSON.parse(v) : v;
    else if (spec.type === 'bool') out[k] = v === 1 || v === true;
    else out[k] = v;
  }
  return out;
}

/** INSERT OR REPLACE a full wire row into its local table. */
export async function putRow(db: SqlDriver, def: EntityDef, row: Record<string, unknown>): Promise<void> {
  const cols = allColumns(def);
  const names = Object.keys(row).filter((k) => k in cols);
  const sql = `INSERT OR REPLACE INTO ${def.table} (${names.map((n) => `"${n}"`).join(', ')}) VALUES (${names.map(() => '?').join(', ')})`;
  await db.run(sql, names.map((n) => encodeValue(cols[n], row[n])));
}
