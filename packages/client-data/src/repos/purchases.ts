import { ledgerSides, lineTotal, type BaseUnit } from '@mm/core';
import type { LocalStore, Writer } from '../store';
import { ValidationError } from '../store';
import { addMovement, defaultStoreId } from './stock';
import { insertPayment } from './payments';

export interface PurchaseLineInput {
  variantId: string;
  qtyBase: number;
  ratePaise: number;
  rateUnit: string;
  discountPaise?: number;
  taxRateBp?: number;
}

export interface PurchaseInput {
  supplierId: string;
  invoiceNo?: string;
  purchaseDate: string; // YYYY-MM-DD
  lines: PurchaseLineInput[];
  discountPaise?: number;
  chargesPaise?: number;
  notes?: string;
  /** 'NONE' saves a draft (no stock change). 'ALL' marks every line received. */
  receive?: 'NONE' | 'ALL';
  payment?: { amountPaise: number; mode: 'CASH' | 'UPI' | 'BANK' | 'CHEQUE' | 'OTHER'; referenceNo?: string };
}

export async function createPurchase(store: LocalStore, input: PurchaseInput): Promise<string> {
  if (input.lines.length === 0) throw new ValidationError('Add at least one product');
  const locationId = await defaultStoreId(store);
  return store.write(async (w) => {
    let subtotal = 0;
    let tax = 0;
    const lines: (PurchaseLineInput & { total: number })[] = [];
    for (const l of input.lines) {
      if (l.qtyBase <= 0) throw new ValidationError('Quantity must be more than zero');
      const v = await w.tx.get<{ base_unit: BaseUnit }>('SELECT base_unit FROM product_variants WHERE id = ?', [l.variantId]);
      if (!v) throw new ValidationError('Product not found');
      const gross = lineTotal(l.qtyBase, l.ratePaise, l.rateUnit, v.base_unit) - (l.discountPaise ?? 0);
      const lineTax = Math.round((gross * (l.taxRateBp ?? 0)) / 10000);
      subtotal += gross;
      tax += lineTax;
      lines.push({ ...l, total: gross + lineTax });
    }
    const total = subtotal + tax + (input.chargesPaise ?? 0) - (input.discountPaise ?? 0);
    const number = await w.nextNumber('PUR');
    const purchaseId = await w.create('purchases', {
      number,
      supplier_id: input.supplierId,
      invoice_no: input.invoiceNo ?? null,
      purchase_date: input.purchaseDate,
      status: 'DRAFT',
      subtotal_paise: subtotal,
      discount_paise: input.discountPaise ?? 0,
      tax_paise: tax,
      charges_paise: input.chargesPaise ?? 0,
      total_paise: total,
      receiving_location_id: locationId,
      notes: input.notes ?? null,
    });
    for (const l of lines) {
      await w.create('purchase_items', {
        purchase_id: purchaseId,
        variant_id: l.variantId,
        qty_base: l.qtyBase,
        received_qty_base: 0,
        rate_paise: l.ratePaise,
        rate_unit: l.rateUnit,
        discount_paise: l.discountPaise ?? 0,
        tax_rate_bp: l.taxRateBp ?? 0,
        line_total_paise: l.total,
      });
    }
    await w.audit('purchase.create', 'purchases', purchaseId, { after: { number, total } });
    if (input.receive === 'ALL') await receiveInTx(w, purchaseId, 'ALL');
    if (input.payment && input.payment.amountPaise > 0) {
      await insertPayment(w, { partyType: 'SUPPLIER', partyId: input.supplierId, direction: 'OUT', ...input.payment, purchaseId, note: `Purchase ${number}` });
    }
    return purchaseId;
  });
}

/**
 * Mark goods received (fully or partly). Only received quantities increase stock (PRD §8.3).
 * The supplier is credited for the value received; the last receipt posts any remainder so the
 * ledger always totals the purchase amount exactly.
 */
export async function receivePurchase(store: LocalStore, purchaseId: string, received: 'ALL' | Record<string, number>) {
  return store.write((w) => receiveInTx(w, purchaseId, received));
}

async function receiveInTx(w: Writer, purchaseId: string, received: 'ALL' | Record<string, number>) {
  const p = await w.tx.get<{ id: string; number: string; supplier_id: string; status: string; total_paise: number; receiving_location_id: string }>(
    'SELECT id, number, supplier_id, status, total_paise, receiving_location_id FROM purchases WHERE id = ?',
    [purchaseId],
  );
  if (!p) throw new ValidationError('Purchase not found');
  if (p.status === 'RECEIVED' || p.status === 'CANCELLED') throw new ValidationError('This purchase is already closed');
  const items = await w.tx.all<{ id: string; variant_id: string; qty_base: number; received_qty_base: number; line_total_paise: number; rate_paise: number; rate_unit: string }>(
    'SELECT id, variant_id, qty_base, received_qty_base, line_total_paise, rate_paise, rate_unit FROM purchase_items WHERE purchase_id = ?',
    [purchaseId],
  );
  const receiptId = await w.insert('purchase_receipts', { purchase_id: purchaseId, received_at: w.nowIso() });
  let valueReceived = 0;
  let allDone = true;
  for (const it of items) {
    const open = it.qty_base - it.received_qty_base;
    const qty = received === 'ALL' ? open : Math.min(open, received[it.id] ?? 0);
    if (qty > 0) {
      await addMovement(w, {
        variantId: it.variant_id,
        locationId: p.receiving_location_id,
        qtyDeltaBase: qty,
        type: 'PURCHASE_RECEIVED',
        refType: 'purchase',
        refId: purchaseId,
        unitCostPaise: it.rate_paise,
      });
      await w.update('purchase_items', it.id, { received_qty_base: it.received_qty_base + qty });
      valueReceived += Math.round((it.line_total_paise * qty) / it.qty_base);
    }
    if (it.received_qty_base + qty < it.qty_base) allDone = false;
  }
  const posted = await w.tx.get<{ c: number }>(
    `SELECT COALESCE(SUM(credit_paise), 0) AS c FROM ledger_entries WHERE source_type = 'PURCHASE' AND source_id = ?`,
    [purchaseId],
  );
  const amount = allDone ? p.total_paise - (posted?.c ?? 0) : valueReceived;
  if (amount > 0) {
    await w.insert('ledger_entries', {
      party_type: 'SUPPLIER',
      party_id: p.supplier_id,
      ...ledgerSides('PURCHASE', amount),
      source_type: 'PURCHASE',
      source_id: purchaseId,
      occurred_at: w.nowIso(),
      narration: `Purchase ${p.number}`,
    });
  }
  await w.update('purchases', purchaseId, { status: allDone ? 'RECEIVED' : 'PARTIALLY_RECEIVED' });
  await w.audit('purchase.receive', 'purchases', purchaseId, { after: { receiptId, complete: allDone } });
}

export async function listPurchases(
  store: LocalStore,
  f: { supplierId?: string; from?: string; to?: string; status?: string; variantId?: string } = {},
) {
  const where: string[] = ['1=1'];
  const params: string[] = [];
  if (f.supplierId) (where.push('p.supplier_id = ?'), params.push(f.supplierId));
  if (f.from) (where.push('p.purchase_date >= ?'), params.push(f.from));
  if (f.to) (where.push('p.purchase_date <= ?'), params.push(f.to));
  if (f.status) (where.push('p.status = ?'), params.push(f.status));
  if (f.variantId) (where.push('EXISTS (SELECT 1 FROM purchase_items i WHERE i.purchase_id = p.id AND i.variant_id = ?)'), params.push(f.variantId));
  return store.db.all<{ id: string; number: string; invoice_no: string | null; supplier_name: string; purchase_date: string; status: string; total_paise: number; paid_paise: number }>(
    `SELECT p.id, p.number, p.invoice_no, s.name AS supplier_name, p.purchase_date, p.status, p.total_paise,
            COALESCE((SELECT SUM(amount_paise) FROM payments pay WHERE pay.party_type = 'SUPPLIER' AND pay.purchase_id = p.id), 0) AS paid_paise
       FROM purchases p JOIN suppliers s ON s.id = p.supplier_id
      WHERE ${where.join(' AND ')} ORDER BY p.purchase_date DESC, p.number DESC`,
    params,
  );
}

export function paymentStatus(totalPaise: number, paidPaise: number): 'PAID' | 'PARTIAL' | 'UNPAID' {
  if (paidPaise <= 0) return 'UNPAID';
  return paidPaise >= totalPaise ? 'PAID' : 'PARTIAL';
}
