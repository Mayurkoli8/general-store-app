import { uuidv7, validateMovement, type MovementType } from '@mm/core';
import type { LocalStore, Writer } from '../store';
import { ValidationError } from '../store';

export async function defaultStoreId(store: LocalStore): Promise<string> {
  const r = await store.db.get<{ id: string }>(
    `SELECT id FROM stock_locations WHERE type = 'STORE' AND is_active = 1 ORDER BY is_default DESC, created_at LIMIT 1`,
  );
  if (!r) throw new ValidationError('No store location yet. Sync once with internet to download business setup.');
  return r.id;
}

export async function listLocations(store: LocalStore, type?: 'STORE' | 'WAREHOUSE' | 'VEHICLE' | 'OTHER') {
  return store.db.all<{ id: string; name: string; type: string; vehicle_number: string | null }>(
    `SELECT id, name, type, vehicle_number FROM stock_locations WHERE is_active = 1 ${type ? 'AND type = ?' : ''} ORDER BY name`,
    type ? [type] : [],
  );
}

export async function createVehicle(store: LocalStore, name: string, vehicleNumber?: string) {
  return store.write((w) => w.create('stock_locations', { name, type: 'VEHICLE', vehicle_number: vehicleNumber ?? null }));
}

export async function onHand(db: LocalStore['db'], variantId: string, locationId: string): Promise<number> {
  const r = await db.get<{ q: number }>(
    'SELECT COALESCE(SUM(qty_delta_base), 0) AS q FROM stock_movements WHERE variant_id = ? AND location_id = ?',
    [variantId, locationId],
  );
  return r?.q ?? 0;
}

/** Record a movement inside an open write. Direction is validated against the movement type. */
export async function addMovement(
  w: Writer,
  m: {
    variantId: string;
    locationId: string;
    qtyDeltaBase: number;
    type: MovementType;
    refType?: string;
    refId?: string;
    transferId?: string;
    note?: string;
    unitCostPaise?: number | null;
    reversesId?: string;
  },
): Promise<string> {
  validateMovement(m.type, m.qtyDeltaBase, !!m.reversesId);
  return w.insert('stock_movements', {
    variant_id: m.variantId,
    location_id: m.locationId,
    qty_delta_base: m.qtyDeltaBase,
    type: m.type,
    ref_type: m.refType ?? null,
    ref_id: m.refId ?? null,
    transfer_id: m.transferId ?? null,
    note: m.note ?? null,
    unit_cost_paise: m.unitCostPaise ?? null,
    reverses_id: m.reversesId ?? null,
    occurred_at: w.nowIso(),
  });
}

/** Move stock between two of our locations (store → vehicle and back). Two linked movements. */
export async function transfer(
  w: Writer,
  t: { variantId: string; fromId: string; toId: string; qtyBase: number; refType: string; refId: string; note?: string },
): Promise<string> {
  if (t.qtyBase <= 0) throw new ValidationError('Transfer quantity must be more than zero');
  const transferId = uuidv7();
  await addMovement(w, { variantId: t.variantId, locationId: t.fromId, qtyDeltaBase: -t.qtyBase, type: 'TRANSFER_OUT', refType: t.refType, refId: t.refId, transferId, note: t.note });
  await addMovement(w, { variantId: t.variantId, locationId: t.toId, qtyDeltaBase: t.qtyBase, type: 'TRANSFER_IN', refType: t.refType, refId: t.refId, transferId, note: t.note });
  return transferId;
}

/**
 * Stock adjustment (PRD §7.2): counted quantity or a delta, always with a reason.
 * Never overwrites stock: it records the difference as a movement.
 */
export async function adjustStock(
  store: LocalStore,
  input: {
    variantId: string;
    locationId?: string;
    countedBase?: number;
    deltaBase?: number;
    type?: 'ADJUSTMENT' | 'DAMAGED' | 'EXPIRED';
    reason: string;
  },
): Promise<{ before: number; after: number }> {
  if (!input.reason?.trim()) throw new ValidationError('Please give a reason for the stock change');
  const locationId = input.locationId ?? (await defaultStoreId(store));
  const type = input.type ?? 'ADJUSTMENT';
  return store.write(async (w) => {
    const before = await onHand(w.tx, input.variantId, locationId);
    let delta = input.countedBase != null ? input.countedBase - before : (input.deltaBase ?? 0);
    if (type !== 'ADJUSTMENT') delta = -Math.abs(delta);
    if (delta === 0) throw new ValidationError('No change in quantity');
    await addMovement(w, { variantId: input.variantId, locationId, qtyDeltaBase: delta, type, refType: 'adjustment', note: input.reason.trim() });
    await w.audit('stock.adjust', 'product_variants', input.variantId, { before: { qty: before }, after: { qty: before + delta }, reason: input.reason });
    return { before, after: before + delta };
  });
}
