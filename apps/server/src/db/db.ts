/**
 * Thin database interface so the server runs on real PostgreSQL (pg) in production
 * and on PGlite (Postgres compiled to WASM, in-process) for development and tests.
 */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string): Promise<void>;
  /** Runs fn in one transaction. businessId sets app.business_id for row-level security. */
  tx<T>(fn: (q: Db) => Promise<T>, opts?: { businessId?: string }): Promise<T>;
  close(): Promise<void>;
}

type Queryable = { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }> };

function wrap(q: Queryable, exec: (sql: string) => Promise<unknown>): Omit<Db, 'tx' | 'close'> {
  return {
    async query<T>(sql: string, params: unknown[] = []) {
      return (await q.query(sql, params)).rows as T[];
    },
    async exec(sql: string) {
      await exec(sql);
    },
  };
}

export async function openPglite(dataDir?: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  const pg = new PGlite(dataDir);
  await pg.waitReady;
  const base = wrap(pg, (s) => pg.exec(s));
  return {
    ...base,
    async tx(fn, opts) {
      return pg.transaction(async (t) => {
        const inner = wrap(t, (s) => t.exec(s));
        if (opts?.businessId) await t.query(`SELECT set_config('app.business_id', $1, true)`, [opts.businessId]);
        return fn({ ...inner, tx: () => Promise.reject(new Error('Nested transactions are not supported')), close: async () => {} });
      }) as Promise<never>;
    },
    async close() {
      await pg.close();
    },
  };
}

export async function openPostgres(connectionString: string, opts: { max?: number; onPool?: (pool: unknown) => void } = {}): Promise<Db> {
  const { default: pg } = await import('pg');
  // BIGINT → number (all our quantities and paise are far below 2^53).
  pg.types.setTypeParser(20, (v: string) => Number(v));
  const pool = new pg.Pool({ connectionString, max: opts.max ?? 10, idleTimeoutMillis: 10_000 });
  opts.onPool?.(pool);
  const base = wrap(pool, (s) => pool.query(s));
  return {
    ...base,
    async tx(fn, opts) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        if (opts?.businessId) await client.query(`SELECT set_config('app.business_id', $1, true)`, [opts.businessId]);
        const inner = wrap(client, (s) => client.query(s));
        const out = await fn({ ...inner, tx: () => Promise.reject(new Error('Nested transactions are not supported')), close: async () => {} });
        await client.query('COMMIT');
        return out;
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
}
