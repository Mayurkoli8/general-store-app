import { lineTotal, type BaseUnit } from '@mm/core';
import type { LocalStore } from '../store';
import { ValidationError } from '../store';
import { addMovement, defaultStoreId } from './stock';

export interface RetailLineInput {
  variantId: string;
  qtyBase: number;
  /** Unit the employee entered (kg, g…). Kept for display. */
  enteredUnit?: string;
  /** Needed only for bills. Rate per `rateUnit`. */
  ratePaise?: number;
  rateUnit?: string;
}

/**
 * Quick retail stock-out (PRD §9.1): records what was sold and deducts store stock.
 * mode 'BILL' additionally prices the lines for a customer invoice (PRD §9.3).
 */
export async function recordRetailSale(
  store: LocalStore,
  input: {
    mode?: 'STOCK_OUT' | 'BILL';
    lines: RetailLineInput[];
    customerName?: string;
    customerPhone?: string;
    paymentMode?: 'CASH' | 'UPI' | 'BANK' | 'CHEQUE' | 'OTHER';
    note?: string;
  },
): Promise<{ saleId: string; number: string; totalPaise: number }> {
  const mode = input.mode ?? 'STOCK_OUT';
  const lines = input.lines.filter((l) => l.qtyBase > 0);
  if (lines.length === 0) throw new ValidationError('Add at least one product with a quantity');
  const locationId = await defaultStoreId(store);
  return store.write(async (w) => {
    const units = new Map<string, BaseUnit>();
    for (const l of lines) {
      const v = await w.tx.get<{ base_unit: BaseUnit }>('SELECT base_unit FROM product_variants WHERE id = ?', [l.variantId]);
      if (!v) throw new ValidationError('Product not found on this phone');
      units.set(l.variantId, v.base_unit);
    }
    const priced = lines.map((l) => {
      const rate = mode === 'BILL' ? (l.ratePaise ?? 0) : 0;
      const total = mode === 'BILL' && l.rateUnit ? lineTotal(l.qtyBase, rate, l.rateUnit, units.get(l.variantId)!) : 0;
      return { ...l, rate, total };
    });
    const totalPaise = priced.reduce((a, l) => a + l.total, 0);
    const number = await w.nextNumber(mode === 'BILL' ? 'RB' : 'RS');
    const saleId = await w.insert('retail_sales', {
      number,
      mode,
      customer_name: input.customerName ?? null,
      customer_phone: input.customerPhone ?? null,
      total_paise: totalPaise,
      payment_mode: input.paymentMode ?? null,
      location_id: locationId,
      sold_at: w.nowIso(),
      note: input.note ?? null,
    });
    for (const l of priced) {
      await w.insert('retail_sale_items', {
        sale_id: saleId,
        variant_id: l.variantId,
        qty_base: l.qtyBase,
        entered_unit: l.enteredUnit ?? null,
        rate_paise: l.rate,
        line_total_paise: l.total,
      });
      await addMovement(w, { variantId: l.variantId, locationId, qtyDeltaBase: -l.qtyBase, type: 'RETAIL_SALE', refType: 'retail_sale', refId: saleId });
    }
    return { saleId, number, totalPaise };
  });
}

/** Mistakes are corrected with a reversing sale, never by deleting the original. */
export async function reverseRetailSale(store: LocalStore, saleId: string, reason: string) {
  store.require('retail.reverse');
  if (!reason.trim()) throw new ValidationError('Please give a reason');
  const sale = await store.getRow<{ id: string; number: string; location_id: string; mode: string; total_paise: number }>('retail_sales', saleId);
  if (!sale) throw new ValidationError('Sale not found');
  const already = await store.db.get('SELECT 1 FROM retail_sales WHERE reverses_id = ?', [saleId]);
  if (already) throw new ValidationError('This sale was already reversed');
  const items = await store.db.all<{ variant_id: string; qty_base: number; rate_paise: number; line_total_paise: number }>(
    'SELECT variant_id, qty_base, rate_paise, line_total_paise FROM retail_sale_items WHERE sale_id = ?',
    [saleId],
  );
  const movements = await store.db.all<{ id: string; variant_id: string; qty_delta_base: number }>(
    `SELECT id, variant_id, qty_delta_base FROM stock_movements WHERE ref_type = 'retail_sale' AND ref_id = ?`,
    [saleId],
  );
  return store.write(async (w) => {
    const number = await w.nextNumber('RR');
    const revId = await w.insert('retail_sales', {
      number,
      mode: sale.mode,
      total_paise: -sale.total_paise,
      location_id: sale.location_id,
      sold_at: w.nowIso(),
      reverses_id: saleId,
      note: reason,
    });
    for (const i of items) {
      await w.insert('retail_sale_items', { sale_id: revId, variant_id: i.variant_id, qty_base: -i.qty_base, rate_paise: i.rate_paise, line_total_paise: -i.line_total_paise });
    }
    for (const m of movements) {
      await addMovement(w, {
        variantId: m.variant_id,
        locationId: sale.location_id,
        qtyDeltaBase: -m.qty_delta_base,
        type: 'RETAIL_SALE',
        refType: 'retail_sale',
        refId: revId,
        reversesId: m.id,
        note: reason,
      });
    }
    await w.audit('retail.reverse', 'retail_sales', saleId, { reason });
    return revId;
  });
}

export async function listRetailSales(store: LocalStore, fromIso: string, toIso: string) {
  return store.db.all<{ id: string; number: string; mode: string; total_paise: number; sold_at: string; items: number; reverses_id: string | null }>(
    `SELECT s.id, s.number, s.mode, s.total_paise, s.sold_at, s.reverses_id,
            (SELECT COUNT(*) FROM retail_sale_items i WHERE i.sale_id = s.id) AS items
       FROM retail_sales s WHERE s.sold_at >= ? AND s.sold_at < ? ORDER BY s.sold_at DESC`,
    [fromIso, toIso],
  );
}
