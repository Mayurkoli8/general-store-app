/**
 * PostgreSQL schema. Tenant tables are generated from the shared entity registry
 * (packages/core/src/entities.ts) so device, server and validation can never drift apart.
 * Platform tables (users, devices, tokens, change feed, idempotency) are written by hand below.
 */
import { allColumns, ENTITIES, type ColSpec, type EntityDef } from '@mm/core';
import type { Db } from './db';

const PLATFORM_DDL = `
CREATE TABLE IF NOT EXISTS schema_migrations (version INT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  email TEXT UNIQUE,
  password_hash TEXT,
  google_sub TEXT UNIQUE,
  preferred_language TEXT NOT NULL DEFAULT 'en',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS devices (
  id UUID PRIMARY KEY,
  business_id UUID NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id),
  device_code TEXT NOT NULL,
  platform TEXT,
  app_version TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  UNIQUE (business_id, device_code)
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id UUID PRIMARY KEY,
  device_id UUID NOT NULL REFERENCES devices(id),
  user_id UUID NOT NULL REFERENCES users(id),
  business_id UUID NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  rotated_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS change_feed (
  seq BIGSERIAL PRIMARY KEY,
  business_id UUID NOT NULL,
  entity TEXT NOT NULL,
  entity_id UUID NOT NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_change_feed_biz_seq ON change_feed (business_id, seq);

CREATE TABLE IF NOT EXISTS processed_ops (
  op_id UUID PRIMARY KEY,
  business_id UUID NOT NULL,
  device_id UUID NOT NULL,
  result JSONB NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS backups (
  id UUID PRIMARY KEY,
  business_id UUID NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('AUTO','MANUAL')),
  storage_url TEXT,
  drive_file_id TEXT,
  size_bytes BIGINT NOT NULL,
  sha256 TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID
);
`;

function pgType(spec: ColSpec): string {
  switch (spec.type) {
    case 'uuid':
      return 'UUID';
    case 'int':
      return 'BIGINT';
    case 'real':
      return 'DOUBLE PRECISION';
    case 'bool':
      return 'BOOLEAN';
    case 'json':
      return 'JSONB';
    case 'ts':
      return 'TIMESTAMPTZ';
    case 'date':
      return 'DATE';
    default:
      return 'TEXT';
  }
}

function literal(v: string | number | boolean): string {
  return typeof v === 'string' ? `'${v.replace(/'/g, "''")}'` : String(v);
}

export function tenantDDL(): { tables: string[]; constraints: string[] } {
  const tables: string[] = [];
  const constraints: string[] = [];
  for (const def of Object.values(ENTITIES) as EntityDef[]) {
    const cols = { ...allColumns(def), ...(def.serverColumns ?? {}) };
    const lines = Object.entries(cols).map(([name, spec]) => {
      let d = `"${name}" ${pgType(spec)}`;
      if (name === 'id') d += ' PRIMARY KEY';
      if (spec.required && name !== 'id' && spec.default === undefined) d += ' NOT NULL';
      if (spec.default !== undefined) d += ` NOT NULL DEFAULT ${literal(spec.default)}`;
      if (spec.enum) d += ` CHECK ("${name}" IN (${spec.enum.map((e) => literal(e)).join(', ')}))`;
      return d;
    });
    if (def.kind === 'mutable') lines.push(`CHECK (version >= 0)`);
    tables.push(`CREATE TABLE IF NOT EXISTS ${def.table} (\n  ${lines.join(',\n  ')}\n);`);
    tables.push(`CREATE INDEX IF NOT EXISTS ix_${def.table}_biz ON ${def.table} (business_id);`);
    for (const idx of def.indexes ?? []) {
      tables.push(`CREATE INDEX IF NOT EXISTS ix_${def.table}_${idx.join('_')} ON ${def.table} (business_id, ${idx.join(', ')});`);
    }
    for (const u of def.unique ?? []) {
      tables.push(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${def.table}_${u.join('_')} ON ${def.table} (business_id, ${u.join(', ')});`);
    }
    // Tenant isolation, second line of defence (the API already filters every query by business_id).
    tables.push(`ALTER TABLE ${def.table} ENABLE ROW LEVEL SECURITY;`);
    tables.push(
      `DO $$ BEGIN CREATE POLICY tenant_isolation ON ${def.table} USING (business_id = current_setting('app.business_id', true)::uuid); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
    );
    for (const [name, spec] of Object.entries(def.columns)) {
      if (spec.ref) {
        const fk = `fk_${def.table}_${name}`;
        constraints.push(
          `DO $$ BEGIN ALTER TABLE ${def.table} ADD CONSTRAINT ${fk} FOREIGN KEY ("${name}") REFERENCES ${spec.ref}(id); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
        );
      }
    }
  }
  constraints.push(`CREATE UNIQUE INDEX IF NOT EXISTS ux_businesses_code ON businesses (business_code);`);
  return { tables, constraints };
}

export function fullSchemaSql(): string {
  const { tables, constraints } = tenantDDL();
  return [PLATFORM_DDL, ...tables, ...constraints, 'INSERT INTO schema_migrations (version) VALUES (1) ON CONFLICT DO NOTHING;'].join('\n');
}

/** Changes after the first release, applied in order. Each must be safe to run on a fresh database too. */
const MIGRATIONS: { version: number; sql: string }[] = [
  {
    version: 2,
    sql: `ALTER TABLE businesses ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ACTIVE';
          ALTER TABLE businesses ADD COLUMN IF NOT EXISTS locked_at TIMESTAMPTZ;
          ALTER TABLE businesses ADD COLUMN IF NOT EXISTS lock_reason TEXT;
          ALTER TABLE businesses ADD COLUMN IF NOT EXISTS max_users BIGINT;
          ALTER TABLE businesses ADD COLUMN IF NOT EXISTS paid_until DATE;
          ALTER TABLE businesses ADD COLUMN IF NOT EXISTS platform_notes TEXT;`,
  },
];

export async function migrate(db: Db): Promise<void> {
  const done = await db
    .query<{ version: number }>('SELECT version FROM schema_migrations')
    .catch(() => [] as { version: number }[]);
  const applied = new Set(done.map((r) => Number(r.version)));
  if (!applied.has(1)) await db.exec(fullSchemaSql());
  for (const m of MIGRATIONS) {
    if (applied.has(m.version)) continue;
    await db.exec(m.sql);
    await db.query('INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING', [m.version]);
  }
}
