/**
 * Minimal async SQL interface. Implemented by:
 *  - expo-sqlite on the phone (apps/mobile/src/data/expoDriver.ts)
 *  - node:sqlite in tests and tools (./node.ts)
 */
export type SqlValue = string | number | null;

export interface SqlDriver {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: SqlValue[]): Promise<void>;
  all<T = Record<string, unknown>>(sql: string, params?: SqlValue[]): Promise<T[]>;
  get<T = Record<string, unknown>>(sql: string, params?: SqlValue[]): Promise<T | undefined>;
  /** Runs fn atomically. Everything fn writes commits together or not at all. */
  transaction<T>(fn: (tx: SqlDriver) => Promise<T>): Promise<T>;
}
