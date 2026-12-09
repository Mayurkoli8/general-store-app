/**
 * Encrypted, tenant-specific backups (PRD §18.3).
 * A per-business key is derived from the server master key with HKDF, so one tenant's key
 * can never decrypt another tenant's backup. AES-256-GCM authenticates the content.
 * The resulting blob can be stored in object storage and/or copied to the owner's Google Drive.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { ENTITIES, rowToWire, uuidv7, type EntityDef } from '@mm/core';
import type { Db } from './db/db';
import { sha256 } from './auth';

function tenantKey(masterKey: string, businessId: string): Buffer {
  return Buffer.from(hkdfSync('sha256', Buffer.from(masterKey), Buffer.from(businessId), 'mm-backup-v1', 32));
}

export function encryptBackup(masterKey: string, businessId: string, data: unknown): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', tenantKey(masterKey, businessId), iv);
  const body = Buffer.concat([cipher.update(gzipSync(JSON.stringify(data))), cipher.final()]);
  return Buffer.concat([Buffer.from('MMB1'), iv, cipher.getAuthTag(), body]);
}

export function decryptBackup(masterKey: string, businessId: string, blob: Buffer): unknown {
  if (blob.subarray(0, 4).toString() !== 'MMB1') throw new Error('Not a backup file');
  const iv = blob.subarray(4, 16);
  const tag = blob.subarray(16, 32);
  const decipher = createDecipheriv('aes-256-gcm', tenantKey(masterKey, businessId), iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(blob.subarray(32)), decipher.final()]);
  return JSON.parse(gunzipSync(plain).toString());
}

export async function snapshotTenant(db: Db, businessId: string) {
  const tables: Record<string, unknown[]> = {};
  for (const [name, def] of Object.entries(ENTITIES) as [string, EntityDef][]) {
    const rows = await db.query<Record<string, unknown>>(`SELECT * FROM ${def.table} WHERE business_id = $1 ORDER BY id`, [businessId]);
    tables[name] = rows.map((r) => rowToWire(def, r));
  }
  return { format: 'mm-backup', version: 1, businessId, createdAt: new Date().toISOString(), tables };
}

export async function exportBackup(db: Db, businessId: string, userId: string | null, masterKey: string, kind: 'AUTO' | 'MANUAL') {
  const snapshot = await snapshotTenant(db, businessId);
  const blob = encryptBackup(masterKey, businessId, snapshot);
  const id = uuidv7();
  const hash = sha256(blob);
  await db.query('INSERT INTO backups (id, business_id, kind, size_bytes, sha256, created_by) VALUES ($1, $2, $3, $4, $5, $6)', [
    id,
    businessId,
    kind,
    blob.length,
    hash,
    userId,
  ]);
  return {
    backupId: id,
    sha256: hash,
    sizeBytes: blob.length,
    counts: Object.fromEntries(Object.entries(snapshot.tables).map(([k, v]) => [k, v.length])),
    data: blob.toString('base64'),
  };
}
