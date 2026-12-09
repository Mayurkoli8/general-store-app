/**
 * Stock is never stored as truth. It is the sum of stock movements (the ledger).
 * These pure functions are used by device queries, server rebuild jobs and tests.
 */

export const MOVEMENT_TYPES = [
  'OPENING_STOCK',
  'PURCHASE_RECEIVED',
  'RETAIL_SALE',
  'WHOLESALE_DELIVERY',
  'PRODUCTION_CONSUMPTION',
  'PRODUCTION_OUTPUT',
  'CUSTOMER_RETURN',
  'SUPPLIER_RETURN',
  'DAMAGED',
  'EXPIRED',
  'ADJUSTMENT',
  'TRANSFER_OUT',
  'TRANSFER_IN',
  'DELIVERY_SHORTAGE',
] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

/** Movement types that may only reduce stock / only increase it. ADJUSTMENT can go either way. */
const OUTBOUND: ReadonlySet<MovementType> = new Set([
  'RETAIL_SALE',
  'WHOLESALE_DELIVERY',
  'PRODUCTION_CONSUMPTION',
  'SUPPLIER_RETURN',
  'DAMAGED',
  'EXPIRED',
  'TRANSFER_OUT',
  'DELIVERY_SHORTAGE',
]);
const INBOUND: ReadonlySet<MovementType> = new Set([
  'OPENING_STOCK',
  'PURCHASE_RECEIVED',
  'PRODUCTION_OUTPUT',
  'CUSTOMER_RETURN',
  'TRANSFER_IN',
]);

export function validateMovement(type: MovementType, qtyDeltaBase: number, isReversal = false): void {
  if (!Number.isInteger(qtyDeltaBase) || qtyDeltaBase === 0) {
    throw new Error('Stock movement quantity must be a non-zero whole number of base units');
  }
  if (isReversal) return; // reversals carry the opposite sign of the original
  if (OUTBOUND.has(type) && qtyDeltaBase > 0) throw new Error(`${type} must reduce stock`);
  if (INBOUND.has(type) && qtyDeltaBase < 0) throw new Error(`${type} must increase stock`);
}

export interface MovementLike {
  variant_id: string;
  location_id: string;
  qty_delta_base: number;
  type: MovementType | string;
}

export const balanceKey = (variantId: string, locationId: string) => `${variantId}|${locationId}`;

export function computeBalances(movements: Iterable<MovementLike>): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of movements) {
    const k = balanceKey(m.variant_id, m.location_id);
    out.set(k, (out.get(k) ?? 0) + m.qty_delta_base);
  }
  return out;
}

export interface StockSummary {
  onHand: number;
  purchased: number;
  sold: number;
  delivered: number;
  returned: number;
  damaged: number;
  produced: number;
  consumed: number;
  adjusted: number;
}

export function summarizeMovements(movements: Iterable<MovementLike>): StockSummary {
  const s: StockSummary = { onHand: 0, purchased: 0, sold: 0, delivered: 0, returned: 0, damaged: 0, produced: 0, consumed: 0, adjusted: 0 };
  for (const m of movements) {
    const q = m.qty_delta_base;
    s.onHand += q;
    switch (m.type) {
      case 'PURCHASE_RECEIVED':
      case 'OPENING_STOCK':
        s.purchased += q;
        break;
      case 'RETAIL_SALE':
        s.sold -= q;
        break;
      case 'WHOLESALE_DELIVERY':
        s.delivered -= q;
        break;
      case 'CUSTOMER_RETURN':
        s.returned += q;
        break;
      case 'DAMAGED':
      case 'EXPIRED':
        s.damaged -= q;
        break;
      case 'PRODUCTION_OUTPUT':
        s.produced += q;
        break;
      case 'PRODUCTION_CONSUMPTION':
        s.consumed -= q;
        break;
      case 'ADJUSTMENT':
        s.adjusted += q;
        break;
    }
  }
  return s;
}

export type StockLevel = 'OK' | 'LOW' | 'OUT' | 'NEGATIVE';

export function stockLevel(availableBase: number, minStockBase: number | null | undefined): StockLevel {
  if (availableBase < 0) return 'NEGATIVE';
  if (availableBase === 0) return 'OUT';
  if (minStockBase != null && minStockBase > 0 && availableBase <= minStockBase) return 'LOW';
  return 'OK';
}

/** Stock count correction: how much to move so the system matches what was physically counted. */
export function adjustmentDelta(currentBase: number, countedBase: number): number {
  return countedBase - currentBase;
}
