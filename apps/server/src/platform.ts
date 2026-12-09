/**
 * Platform (provider) operations: the business lifecycle that only the platform admin controls.
 * Clients cannot self-register; the provider creates each business and its owner login.
 */
import { ENTITIES, SYSTEM_ROLES, rowToWire, uuidv7, type EntityDef, type SystemRoleCode } from '@mm/core';
import type { Db } from './db/db';
import { hashSecret } from './auth';
import { feed, insertRow } from './sync';

export class PlatformError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

/** Category → sensible default modules (editable later in settings). */
export function defaultFeatures(category: string) {
  const manufacturer = ['SPICES', 'MANUFACTURER', 'FOOD'].includes(category);
  const distributor = ['SPICES', 'DISTRIBUTOR', 'DRY_FRUITS', 'GROCERY'].includes(category);
  return {
    production: manufacturer,
    wholesale: distributor,
    retail_billing: true,
    barcode: true,
    suppliers: true,
    customer_credit: true,
    vehicle_delivery: distributor,
    multi_warehouse: false,
    expiry: false,
    tax: false,
  };
}

function makeBusinessCode(name: string): string {
  const letters = name.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5) || 'SHOP';
  return letters + String(Math.floor(10 + Math.random() * 90));
}

export const normalizePhone = (p: string) => p.replace(/[\s-]+/g, '');

export interface NewBusinessInput {
  businessName: string;
  category?: string;
  city?: string;
  ownerName: string;
  ownerPhone: string;
  ownerPassword: string;
  maxUsers?: number | null;
  paidUntil?: string | null;
  notes?: string | null;
  language?: string;
}

/** Create a business with its roles, owner membership and default store. */
export async function createBusiness(db: Db, input: NewBusinessInput): Promise<{ businessId: string; businessCode: string; ownerUserId: string }> {
  if (!input.businessName?.trim() || !input.ownerName?.trim() || !input.ownerPhone?.trim()) {
    throw new PlatformError(400, 'Business name, owner name and owner phone are required');
  }
  if (!input.ownerPassword || input.ownerPassword.length < 6) throw new PlatformError(400, 'Owner password must be at least 6 characters');
  const phone = normalizePhone(input.ownerPhone);
  const category = (input.category ?? 'OTHER').toUpperCase();
  const passwordHash = await hashSecret(input.ownerPassword);
  const now = new Date().toISOString();

  return db.tx(async (q) => {
    const existing = (await q.query<{ id: string }>('SELECT id FROM users WHERE phone = $1', [phone]))[0];
    if (existing) {
      const owns = await q.query('SELECT 1 FROM business_memberships WHERE user_id = $1', [existing.id]);
      if (owns.length > 0) throw new PlatformError(409, 'This phone number already belongs to a user of another business');
    }
    const ownerUserId = existing?.id ?? uuidv7();
    if (existing) {
      await q.query('UPDATE users SET name = $1, password_hash = $2 WHERE id = $3', [input.ownerName.trim(), passwordHash, ownerUserId]);
    } else {
      await q.query('INSERT INTO users (id, name, phone, password_hash, preferred_language) VALUES ($1, $2, $3, $4, $5)', [
        ownerUserId,
        input.ownerName.trim(),
        phone,
        passwordHash,
        input.language ?? 'mr',
      ]);
    }
    const businessId = uuidv7();
    let code = makeBusinessCode(input.businessName);
    for (let i = 0; (await q.query('SELECT 1 FROM businesses WHERE business_code = $1', [code])).length > 0 && i < 50; i++) {
      code = makeBusinessCode(input.businessName);
    }
    await insertRow(q, ENTITIES.businesses, {
      id: businessId,
      business_id: businessId,
      created_at: now,
      version: 1,
      field_meta: {},
      name: input.businessName.trim(),
      category,
      phone,
      address: input.city ?? null,
      tax_mode: 'NONE',
      business_code: code,
      features: defaultFeatures(category),
      settings: { mandatory_retail_billing: false, stale_stock_hours: 6, order_default_status: 'CONFIRMED' },
      status: 'ACTIVE',
      max_users: input.maxUsers ?? null,
      paid_until: input.paidUntil || null,
      platform_notes: input.notes ?? null,
    });
    await feed(q, businessId, 'businesses', businessId);

    const roleIds: Partial<Record<SystemRoleCode, string>> = {};
    for (const [roleCode, role] of Object.entries(SYSTEM_ROLES) as [SystemRoleCode, (typeof SYSTEM_ROLES)[SystemRoleCode]][]) {
      const id = uuidv7();
      roleIds[roleCode] = id;
      await insertRow(q, ENTITIES.roles, {
        id,
        business_id: businessId,
        created_at: now,
        version: 1,
        field_meta: {},
        code: roleCode,
        name: role.name,
        is_system: true,
        permissions: [...role.permissions],
      });
      await feed(q, businessId, 'roles', id);
    }
    const memberId = uuidv7();
    await insertRow(q, ENTITIES.members, {
      id: memberId,
      business_id: businessId,
      created_at: now,
      version: 1,
      field_meta: {},
      user_id: ownerUserId,
      display_name: input.ownerName.trim(),
      phone,
      role_id: roleIds.OWNER!,
      status: 'ACTIVE',
      extra_permissions: [],
      revoked_permissions: [],
    });
    await feed(q, businessId, 'members', memberId);
    const locId = uuidv7();
    await insertRow(q, ENTITIES.stock_locations, {
      id: locId,
      business_id: businessId,
      created_at: now,
      version: 1,
      field_meta: {},
      name: 'Main store',
      type: 'STORE',
      is_default: true,
      is_active: true,
    });
    await feed(q, businessId, 'stock_locations', locId);
    return { businessId, businessCode: code, ownerUserId };
  });
}

/** Tables in an order that is safe to delete from (children before parents), derived from the registry's references. */
export function deletionOrder(): EntityDef[] {
  const defs = Object.values(ENTITIES) as EntityDef[];
  const byTable = new Map(defs.map((d) => [d.table, d]));
  const deps = new Map<string, Set<string>>(); // table → tables it references
  for (const d of defs) {
    deps.set(d.table, new Set(Object.values(d.columns).map((c) => c.ref).filter((r): r is string => !!r && r !== d.table)));
  }
  // Every tenant table references businesses implicitly through business_id.
  const order: EntityDef[] = [];
  const done = new Set<string>();
  // Repeatedly remove tables that nothing remaining references.
  while (done.size < defs.length) {
    const next = defs.find(
      (d) => !done.has(d.table) && ![...deps.entries()].some(([t, refs]) => !done.has(t) && t !== d.table && refs.has(d.table)),
    );
    if (!next) throw new Error('Reference cycle between tables');
    order.push(next);
    done.add(next.table);
  }
  // businesses last (others point at it by business_id).
  return [...order.filter((d) => d.table !== 'businesses'), byTable.get('businesses')!];
}

/**
 * Permanently delete a business and everything it owns. Users who belong to no other business are removed too.
 * Irreversible: the admin UI requires typing the business code, and offers an export first.
 */
export async function deleteBusiness(db: Db, businessId: string): Promise<{ rows: number }> {
  return db.tx(async (q) => {
    const userIds = (await q.query<{ user_id: string }>('SELECT user_id FROM business_memberships WHERE business_id = $1', [businessId])).map((r) => r.user_id);
    let rows = 0;
    await q.query('DELETE FROM refresh_tokens WHERE business_id = $1', [businessId]);
    await q.query('DELETE FROM devices WHERE business_id = $1', [businessId]);
    for (const t of ['change_feed', 'processed_ops', 'backups']) await q.query(`DELETE FROM ${t} WHERE business_id = $1`, [businessId]);
    for (const def of deletionOrder()) {
      const r = await q.query<{ n: number }>(`WITH d AS (DELETE FROM ${def.table} WHERE business_id = $1 RETURNING 1) SELECT COUNT(*)::int AS n FROM d`, [businessId]);
      rows += Number(r[0]?.n ?? 0);
    }
    for (const u of userIds) {
      const other = await q.query('SELECT 1 FROM business_memberships WHERE user_id = $1', [u]);
      if (other.length === 0) {
        await q.query('DELETE FROM refresh_tokens WHERE user_id = $1', [u]);
        await q.query('DELETE FROM devices WHERE user_id = $1', [u]);
        await q.query('DELETE FROM users WHERE id = $1', [u]);
      }
    }
    return { rows };
  });
}

/** Plain JSON export of all of a business's data (for the provider, e.g. before deleting a client). */
export async function exportBusiness(db: Db, businessId: string) {
  const tables: Record<string, unknown[]> = {};
  for (const [name, def] of Object.entries(ENTITIES) as [string, EntityDef][]) {
    const rows = await db.query<Record<string, unknown>>(`SELECT * FROM ${def.table} WHERE business_id = $1 ORDER BY id`, [businessId]);
    tables[name] = rows.map((r) => rowToWire(def, r));
  }
  return { format: 'mm-export', version: 1, businessId, exportedAt: new Date().toISOString(), tables };
}
