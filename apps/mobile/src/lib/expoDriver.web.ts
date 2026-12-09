/**
 * Browser SQLite (WebAssembly build of expo-sqlite). withExclusiveTransactionAsync is not available on web,
 * so transactions use withTransactionAsync, serialised by a JS lock so two writes never interleave.
 */
import * as SQLite from 'expo-sqlite';
import type { SqlDriver, SqlValue } from '@mm/client-data';

class Lock {
  private tail: Promise<unknown> = Promise.resolve();
  run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.tail.then(fn, fn);
    this.tail = next.catch(() => undefined);
    return next;
  }
}

function bind(db: SQLite.SQLiteDatabase, inTx: boolean, lock: Lock): SqlDriver {
  const d: SqlDriver = {
    async exec(sql) {
      await db.execAsync(sql);
    },
    async run(sql, params: SqlValue[] = []) {
      await db.runAsync(sql, params);
    },
    async all<T>(sql: string, params: SqlValue[] = []) {
      return db.getAllAsync<T>(sql, params);
    },
    async get<T>(sql: string, params: SqlValue[] = []) {
      return (await db.getFirstAsync<T>(sql, params)) ?? undefined;
    },
    async transaction<T>(fn: (tx: SqlDriver) => Promise<T>): Promise<T> {
      if (inTx) return fn(d);
      return lock.run(async () => {
        let out!: T;
        await db.withTransactionAsync(async () => {
          out = await fn(bind(db, true, lock));
        });
        return out;
      });
    },
  };
  return d;
}

export async function openBusinessDb(businessId: string): Promise<SqlDriver> {
  const db = await SQLite.openDatabaseAsync(`mm-${businessId}.db`);
  return bind(db, false, new Lock());
}

export async function deleteBusinessDb(businessId: string): Promise<void> {
  await SQLite.deleteDatabaseAsync(`mm-${businessId}.db`).catch(() => undefined);
}
