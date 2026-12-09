/** Wire protocol shared by the device sync client and the server. See docs/01-ARCHITECTURE.md §6. */
import type { Row } from './entities';

export type OpKind = 'insert' | 'upsert';

export interface SyncOp {
  opId: string;
  entity: string;
  entityId: string;
  kind: OpKind;
  /** insert: full row (own columns). upsert: only changed fields (or full row for a new record). */
  payload: Row;
  /** Server version of the row the client last saw; 0 for a brand-new row. */
  baseVersion: number;
  createdAt: string;
}

export type OpResultStatus = 'acked' | 'conflict' | 'rejected';

export interface OpResult {
  opId: string;
  status: OpResultStatus;
  /** Server version of the row after applying (mutable entities). */
  version?: number;
  seq?: number;
  /** Fields kept at the server value because another device changed them first. */
  conflictFields?: string[];
  error?: string;
  /** For conflict/rejected ops: the server's current row (null if it does not exist), so the device can correct itself. */
  row?: Row | null;
}

export interface PushRequest {
  deviceId: string;
  ops: SyncOp[];
}

export interface PushResponse {
  results: OpResult[];
}

export interface PullChange {
  seq: number;
  entity: string;
  row: Row;
}

export interface PullResponse {
  changes: PullChange[];
  nextSince: number;
  hasMore: boolean;
  serverTime: string;
}

export const PUSH_BATCH_SIZE = 200;
export const PULL_PAGE_SIZE = 500;

/** Field-level version stamps stored per mutable row: field → [version, deviceId]. */
export type FieldMeta = Record<string, [number, string]>;

/**
 * Decide which incoming fields conflict with changes another device already made.
 * A field conflicts when it was changed after the client's base version by a different device
 * and the incoming value differs from the stored one.
 */
export function detectFieldConflicts(
  stored: Row,
  fieldMeta: FieldMeta,
  incoming: Row,
  baseVersion: number,
  deviceId: string,
): string[] {
  const conflicts: string[] = [];
  for (const [field, value] of Object.entries(incoming)) {
    const meta = fieldMeta[field];
    if (!meta) continue;
    const [changedAt, byDevice] = meta;
    if (changedAt > baseVersion && byDevice !== deviceId && !sameValue(stored[field], value)) {
      conflicts.push(field);
    }
  }
  return conflicts;
}

export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null && b == null) return true;
  if (typeof a === 'object' || typeof b === 'object') return JSON.stringify(a) === JSON.stringify(b);
  return String(a) === String(b);
}

/** Backoff schedule for failed syncs: 5s, 10s, 20s … capped at 15 min, with ±20% jitter. */
export function backoffMs(attempt: number, rand: () => number = Math.random): number {
  const base = Math.min(5000 * 2 ** Math.max(0, attempt), 15 * 60 * 1000);
  return Math.round(base * (0.8 + rand() * 0.4));
}
