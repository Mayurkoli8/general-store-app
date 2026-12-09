/**
 * node:sqlite driver, for tests and tooling only (not bundled into the app).
 * Mirrors the expo-sqlite driver so the same repositories run in Node.
 */
import { DatabaseSync } from 'node:sqlite';
import type { SqlDriver, SqlValue } from './driver';

export function openNodeDb(path = ':memory:'): SqlDriver & { close(): void } {
  const db = new DatabaseSync(path);
  let depth = 0;
  const driver: SqlDriver & { close(): void } = {
    async exec(sql) {
      db.exec(sql);
    },
    async run(sql, params: SqlValue[] = []) {
      db.prepare(sql).run(...params);
    },
    async all<T>(sql: string, params: SqlValue[] = []) {
      return db.prepare(sql).all(...params) as T[];
    },
    async get<T>(sql: string, params: SqlValue[] = []) {
      return db.prepare(sql).get(...params) as T | undefined;
    },
    async transaction<T>(fn: (tx: SqlDriver) => Promise<T>): Promise<T> {
      // Nested calls join the outer transaction (savepoints keep inner failures contained).
      const name = `sp${depth++}`;
      db.exec(depth === 1 ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${name}`);
      try {
        const out = await fn(driver);
        db.exec(depth === 1 ? 'COMMIT' : `RELEASE ${name}`);
        return out;
      } catch (e) {
        db.exec(depth === 1 ? 'ROLLBACK' : `ROLLBACK TO ${name}`);
        throw e;
      } finally {
        depth--;
      }
    },
    close() {
      db.close();
    },
  };
  return driver;
}
