import * as SQLite from 'expo-sqlite';
import type { SqlDriver, SqlValue } from '@mm/client-data';

type Conn = Pick<SQLite.SQLiteDatabase, 'execAsync' | 'runAsync' | 'getAllAsync' | 'getFirstAsync'>;

function bind(conn: Conn, inTx: boolean, lock: Lock, db: SQLite.SQLiteDatabase): SqlDriver {
  const d: SqlDriver = {
    async exec(sql) {
      await conn.execAsync(sql);
    },
    async run(sql, params: SqlValue[] = []) {
      await conn.runAsync(sql, params);
    },
    async all<T>(sql: string, params: SqlValue[] = []) {
      return conn.getAllAsync<T>(sql, params);
    },
    async get<T>(sql: string, params: SqlValue[] = []) {
      return (await conn.getFirstAsync<T>(sql, params)) ?? undefined;
    },
    async transaction<T>(fn: (tx: SqlDriver) => Promise<T>): Promise<T> {
      // Already inside a transaction: join it.
      if (inTx) return fn(d);
      // One write transaction at a time (sync and user actions can overlap), avoiding "database is locked".
      return lock.run(async () => {
        let out!: T;
        await db.withExclusiveTransactionAsync(async (txn) => {
          out = await fn(bind(txn, true, lock, db));
        });
        return out;
      });
    },
  };
  return d;
}

class Lock {
  private tail: Promise<unknown> = Promise.resolve();
  run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.tail.then(fn, fn);
    this.tail = next.catch(() => undefined);
    return next;
  }
}

/** One database file per business, so a shared phone never mixes two tenants' data. */
export async function openBusinessDb(businessId: string): Promise<SqlDriver> {
  const db = await SQLite.openDatabaseAsync(`mm-${businessId}.db`);
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  return bind(db, false, new Lock(), db);
}

export async function deleteBusinessDb(businessId: string): Promise<void> {
  await SQLite.deleteDatabaseAsync(`mm-${businessId}.db`).catch(() => undefined);
}
