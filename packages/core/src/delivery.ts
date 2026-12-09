import { lineTotal, type Paise } from './money';
import type { BaseUnit } from './units';

// ───────────────────────── Vehicle loading (PRD §12.3–12.4) ─────────────────────────

export interface OrderLineForLoading {
  variant_id: string;
  qty_base: number;
}

export interface LoadingRow {
  variant_id: string;
  required: number;
  inStore: number;
  loaded: number;
  remaining: number;
  shortage: number;
  unavailable: boolean;
}

/**
 * Required loading quantity = sum of product quantities across all assigned orders.
 * `loaded` is what the driver confirmed; missing entries mean nothing loaded yet.
 */
export function computeLoadingSheet(
  lines: OrderLineForLoading[],
  storeStock: Record<string, number>,
  loaded: Record<string, { qty: number; unavailable?: boolean }> = {},
): LoadingRow[] {
  const required = new Map<string, number>();
  for (const l of lines) required.set(l.variant_id, (required.get(l.variant_id) ?? 0) + l.qty_base);
  return [...required.entries()].map(([variant_id, req]) => {
    const entry = loaded[variant_id];
    const qty = entry?.unavailable ? 0 : (entry?.qty ?? 0);
    return {
      variant_id,
      required: req,
      inStore: storeStock[variant_id] ?? 0,
      loaded: qty,
      remaining: Math.max(0, req - qty),
      shortage: Math.max(0, req - qty),
      unavailable: !!entry?.unavailable,
    };
  });
}

/** "Mark all loaded": loaded = required, but never more than what the store has. */
export function loadAll(rows: LoadingRow[]): Record<string, { qty: number; unavailable?: boolean }> {
  const out: Record<string, { qty: number; unavailable?: boolean }> = {};
  for (const r of rows) {
    const qty = Math.max(0, Math.min(r.required, r.inStore));
    out[r.variant_id] = qty === 0 ? { qty: 0, unavailable: true } : { qty };
  }
  return out;
}

export function shortages(rows: LoadingRow[]): LoadingRow[] {
  return rows.filter((r) => r.shortage > 0);
}

// ───────────────────────── Delivery reconciliation (PRD §12.6–12.8) ─────────────────────────

export const DELIVERY_OUTCOMES = ['DELIVERED', 'PARTIAL', 'NOT_AVAILABLE', 'REFUSED', 'OTHER'] as const;
export type DeliveryOutcome = (typeof DELIVERY_OUTCOMES)[number];
export type RemainderAction = 'BACKORDER' | 'CANCEL';

export interface DeliveryLineInput {
  orderItemId: string;
  variantId: string;
  baseUnit: BaseUnit;
  rateUnit: string;
  orderedQtyBase: number;
  deliveredQtyBase: number;
  originalRatePaise: Paise;
  finalRatePaise?: Paise;
  /** Required when the delivered qty is short and the reason is not plain partial. */
  outcome?: DeliveryOutcome;
  remainderAction?: RemainderAction;
  rateChangeReason?: string;
}

export interface DeliveryLineResult {
  orderItemId: string;
  variantId: string;
  orderedQtyBase: number;
  deliveredQtyBase: number;
  remainderQtyBase: number;
  outcome: DeliveryOutcome;
  remainderAction: RemainderAction | null;
  originalRatePaise: Paise;
  finalRatePaise: Paise;
  rateChanged: boolean;
  lineTotalPaise: Paise;
}

export class DeliveryValidationError extends Error {}

export function reconcileDeliveryLine(input: DeliveryLineInput): DeliveryLineResult {
  const { orderedQtyBase: ordered, deliveredQtyBase: delivered } = input;
  if (!Number.isInteger(delivered) || delivered < 0) throw new DeliveryValidationError('Delivered quantity must be 0 or more');
  if (delivered > ordered) throw new DeliveryValidationError('Delivered quantity cannot exceed ordered quantity');
  const finalRate = input.finalRatePaise ?? input.originalRatePaise;
  if (finalRate < 0) throw new DeliveryValidationError('Rate cannot be negative');
  const rateChanged = finalRate !== input.originalRatePaise;
  if (rateChanged && !input.rateChangeReason?.trim()) {
    throw new DeliveryValidationError('A reason is required when changing the rate');
  }
  const remainder = ordered - delivered;
  let outcome: DeliveryOutcome;
  if (remainder === 0) outcome = 'DELIVERED';
  else if (delivered === 0) outcome = input.outcome && input.outcome !== 'DELIVERED' && input.outcome !== 'PARTIAL' ? input.outcome : 'NOT_AVAILABLE';
  else outcome = input.outcome && input.outcome !== 'DELIVERED' ? input.outcome : 'PARTIAL';

  return {
    orderItemId: input.orderItemId,
    variantId: input.variantId,
    orderedQtyBase: ordered,
    deliveredQtyBase: delivered,
    remainderQtyBase: remainder,
    outcome,
    remainderAction: remainder > 0 ? (input.remainderAction ?? 'BACKORDER') : null,
    originalRatePaise: input.originalRatePaise,
    finalRatePaise: finalRate,
    rateChanged,
    lineTotalPaise: lineTotal(delivered, finalRate, input.rateUnit, input.baseUnit),
  };
}

export interface BillSummary {
  lines: DeliveryLineResult[];
  grossPaise: Paise;
  discountPaise: Paise;
  totalPaise: Paise;
  billStatus: 'DELIVERED' | 'PARTIAL' | 'NOT_DELIVERED';
  orderStatus: 'DELIVERED' | 'PARTIALLY_DELIVERED' | 'READY_FOR_DELIVERY' | 'CANCELLED';
  backorderLines: DeliveryLineResult[];
}

export function summarizeBill(lines: DeliveryLineInput[], discountPaise: Paise = 0): BillSummary {
  const results = lines.map(reconcileDeliveryLine);
  const gross = results.reduce((a, r) => a + r.lineTotalPaise, 0);
  if (discountPaise < 0 || discountPaise > gross) throw new DeliveryValidationError('Discount must be between 0 and the bill amount');
  const anyDelivered = results.some((r) => r.deliveredQtyBase > 0);
  const allDelivered = results.every((r) => r.remainderQtyBase === 0);
  const backorderLines = results.filter((r) => r.remainderAction === 'BACKORDER');
  let orderStatus: BillSummary['orderStatus'];
  if (allDelivered) orderStatus = 'DELIVERED';
  else if (anyDelivered) orderStatus = 'PARTIALLY_DELIVERED';
  // Nothing delivered: the order goes back to the queue if anything is backordered, else it is cancelled.
  else orderStatus = backorderLines.length > 0 ? 'READY_FOR_DELIVERY' : 'CANCELLED';
  return {
    lines: results,
    grossPaise: gross,
    discountPaise,
    totalPaise: gross - discountPaise,
    billStatus: allDelivered ? 'DELIVERED' : anyDelivered ? 'PARTIAL' : 'NOT_DELIVERED',
    orderStatus,
    // When nothing was delivered the original order itself is re-queued, so no child order is needed.
    backorderLines: anyDelivered ? backorderLines : [],
  };
}
