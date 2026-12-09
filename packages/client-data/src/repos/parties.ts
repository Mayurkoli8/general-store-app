import { ledgerSides, runningLedger, type PartyType } from '@mm/core';
import type { LocalStore } from '../store';
import { ValidationError } from '../store';

// ───────── Areas (configurable District → Taluka → Village hierarchy) ─────────

export async function createArea(
  store: LocalStore,
  a: { name: string; level: 'DISTRICT' | 'TALUKA' | 'VILLAGE' | 'ZONE'; parentId?: string | null; nameLocal?: Record<string, string> },
) {
  return store.write((w) => w.create('areas', { name: a.name.trim(), level: a.level, parent_id: a.parentId ?? null, name_local: a.nameLocal ?? null }));
}

export async function listAreas(store: LocalStore, level?: string) {
  return store.db.all<{ id: string; name: string; level: string; parent_id: string | null; name_local: string | null }>(
    `SELECT id, name, level, parent_id, name_local FROM areas WHERE is_active = 1 ${level ? 'AND level = ?' : ''} ORDER BY name`,
    level ? [level] : [],
  );
}

// ───────── Retailers ─────────

export interface RetailerInput {
  shopName: string;
  ownerName?: string;
  phone?: string;
  address?: string;
  areaId?: string | null;
  code?: string;
  assignedRepUserId?: string | null;
  paymentTermsDays?: number | null;
  openingBalancePaise?: number;
  notes?: string;
  gps?: { lat: number; lng: number } | null;
}

export async function createRetailer(store: LocalStore, r: RetailerInput): Promise<string> {
  if (!r.shopName.trim()) throw new ValidationError('Shop name is required');
  return store.write(async (w) => {
    const id = await w.create('retailers', {
      shop_name: r.shopName.trim(),
      owner_name: r.ownerName ?? null,
      phone: r.phone ?? null,
      address: r.address ?? null,
      area_id: r.areaId ?? null,
      code: r.code ?? null,
      assigned_rep_user_id: r.assignedRepUserId ?? null,
      payment_terms_days: r.paymentTermsDays ?? null,
      opening_balance_paise: r.openingBalancePaise ?? 0,
      notes: r.notes ?? null,
      gps_lat: r.gps?.lat ?? null,
      gps_lng: r.gps?.lng ?? null,
    });
    if (r.openingBalancePaise && r.openingBalancePaise > 0) {
      await w.insert('ledger_entries', {
        party_type: 'RETAILER',
        party_id: id,
        ...ledgerSides('OPENING', r.openingBalancePaise),
        source_type: 'OPENING',
        source_id: id,
        occurred_at: w.nowIso(),
        narration: 'Opening balance',
      });
    }
    return id;
  });
}

export async function updateRetailer(store: LocalStore, id: string, changes: Partial<Omit<RetailerInput, 'openingBalancePaise'>>) {
  return store.write(async (w) => {
    const row: Record<string, unknown> = {};
    if (changes.shopName !== undefined) row.shop_name = changes.shopName;
    if (changes.ownerName !== undefined) row.owner_name = changes.ownerName;
    if (changes.phone !== undefined) row.phone = changes.phone;
    if (changes.address !== undefined) row.address = changes.address;
    if (changes.areaId !== undefined) row.area_id = changes.areaId;
    if (changes.notes !== undefined) row.notes = changes.notes;
    if (changes.assignedRepUserId !== undefined) row.assigned_rep_user_id = changes.assignedRepUserId;
    const before = await store.getRow('retailers', id);
    const after = await w.update('retailers', id, row);
    await w.audit('retailer.update', 'retailers', id, { before, after });
  });
}

const BALANCE_SQL = (alias: string, type: PartyType) =>
  type === 'RETAILER'
    ? `COALESCE((SELECT SUM(debit_paise - credit_paise) FROM ledger_entries le WHERE le.party_type = 'RETAILER' AND le.party_id = ${alias}.id), 0)`
    : `COALESCE((SELECT SUM(credit_paise - debit_paise) FROM ledger_entries le WHERE le.party_type = 'SUPPLIER' AND le.party_id = ${alias}.id), 0)`;

export interface RetailerRow {
  id: string;
  shop_name: string;
  owner_name: string | null;
  phone: string | null;
  code: string | null;
  address: string | null;
  area_id: string | null;
  area_name: string | null;
  balance_paise: number;
  last_order_at: string | null;
}

export async function listRetailers(store: LocalStore, opts: { search?: string; areaId?: string } = {}): Promise<RetailerRow[]> {
  const where = ['r.is_active = 1'];
  const params: string[] = [];
  if (opts.search?.trim()) {
    const q = `%${opts.search.trim().toLowerCase()}%`;
    where.push(`(lower(r.shop_name) LIKE ? OR lower(COALESCE(r.owner_name,'')) LIKE ? OR COALESCE(r.phone,'') LIKE ? OR lower(COALESCE(a.name,'')) LIKE ? OR lower(COALESCE(r.code,'')) LIKE ?)`);
    params.push(q, q, q, q, q);
  }
  if (opts.areaId) {
    where.push('r.area_id = ?');
    params.push(opts.areaId);
  }
  const showBalance = store.can('retailers.view_balance') || store.can('payments.view_all');
  return store.db.all<RetailerRow>(
    `SELECT r.id, r.shop_name, r.owner_name, r.phone, r.code, r.address, r.area_id, a.name AS area_name,
            ${showBalance ? BALANCE_SQL('r', 'RETAILER') : '0'} AS balance_paise,
            (SELECT MAX(order_date) FROM sales_orders o WHERE o.retailer_id = r.id) AS last_order_at
       FROM retailers r LEFT JOIN areas a ON a.id = r.area_id
      WHERE ${where.join(' AND ')}
      ORDER BY a.name, r.shop_name`,
    params,
  );
}

export async function getRetailer(store: LocalStore, id: string) {
  const rows = await store.db.all<RetailerRow>(
    `SELECT r.id, r.shop_name, r.owner_name, r.phone, r.code, r.address, r.area_id, a.name AS area_name,
            ${BALANCE_SQL('r', 'RETAILER')} AS balance_paise,
            (SELECT MAX(order_date) FROM sales_orders o WHERE o.retailer_id = r.id) AS last_order_at
       FROM retailers r LEFT JOIN areas a ON a.id = r.area_id WHERE r.id = ?`,
    [id],
  );
  return rows[0];
}

export async function partyLedger(store: LocalStore, partyType: PartyType, partyId: string) {
  const entries = await store.db.all<{
    id: string;
    debit_paise: number;
    credit_paise: number;
    source_type: string;
    source_id: string | null;
    occurred_at: string;
    narration: string | null;
  }>(
    `SELECT id, debit_paise, credit_paise, source_type, source_id, occurred_at, narration
       FROM ledger_entries WHERE party_type = ? AND party_id = ? ORDER BY occurred_at, id`,
    [partyType, partyId],
  );
  return runningLedger(partyType, entries);
}

export async function partyBalancePaise(store: LocalStore, partyType: PartyType, partyId: string): Promise<number> {
  const r = await store.db.get<{ b: number }>(
    `SELECT COALESCE(SUM(${partyType === 'RETAILER' ? 'debit_paise - credit_paise' : 'credit_paise - debit_paise'}), 0) AS b
       FROM ledger_entries WHERE party_type = ? AND party_id = ?`,
    [partyType, partyId],
  );
  return r?.b ?? 0;
}

// ───────── Suppliers ─────────

export async function createSupplier(
  store: LocalStore,
  s: { name: string; phone?: string; address?: string; gstin?: string; supplierType?: string; paymentTermsDays?: number; openingBalancePaise?: number; notes?: string },
): Promise<string> {
  if (!s.name.trim()) throw new ValidationError('Supplier name is required');
  return store.write(async (w) => {
    const id = await w.create('suppliers', {
      name: s.name.trim(),
      phone: s.phone ?? null,
      address: s.address ?? null,
      gstin: s.gstin ?? null,
      supplier_type: s.supplierType ?? null,
      payment_terms_days: s.paymentTermsDays ?? null,
      opening_balance_paise: s.openingBalancePaise ?? 0,
      notes: s.notes ?? null,
    });
    if (s.openingBalancePaise && s.openingBalancePaise > 0) {
      await w.insert('ledger_entries', {
        party_type: 'SUPPLIER',
        party_id: id,
        ...ledgerSides('PURCHASE', s.openingBalancePaise),
        source_type: 'OPENING',
        source_id: id,
        occurred_at: w.nowIso(),
        narration: 'Opening balance',
      });
    }
    return id;
  });
}

export async function listSuppliers(store: LocalStore, search?: string) {
  const q = search?.trim() ? `%${search.trim().toLowerCase()}%` : null;
  return store.db.all<{ id: string; name: string; phone: string | null; balance_paise: number }>(
    `SELECT s.id, s.name, s.phone, ${BALANCE_SQL('s', 'SUPPLIER')} AS balance_paise
       FROM suppliers s WHERE s.is_active = 1 ${q ? 'AND (lower(s.name) LIKE ? OR COALESCE(s.phone,\'\') LIKE ?)' : ''}
      ORDER BY s.name`,
    q ? [q, q] : [],
  );
}

export async function listMembers(store: LocalStore) {
  return store.db.all<{ id: string; user_id: string; display_name: string; phone: string | null; role_id: string; role_code: string | null; role_name: string; status: string }>(
    `SELECT m.id, m.user_id, m.display_name, m.phone, m.role_id, r.code AS role_code, r.name AS role_name, m.status
       FROM business_memberships m JOIN roles r ON r.id = m.role_id ORDER BY m.display_name`,
  );
}
