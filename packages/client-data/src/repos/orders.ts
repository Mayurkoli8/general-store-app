import { ORDER_EDITABLE, canTransition, lineTotal, type BaseUnit, type OrderStatus } from '@mm/core';
import type { LocalStore, Writer } from '../store';
import { ValidationError } from '../store';

export interface OrderLineInput {
  variantId: string;
  qtyBase: number;
  ratePaise: number;
  rateUnit: string;
  discountPaise?: number;
}

async function priceLines(w: Writer, lines: OrderLineInput[]) {
  const out: (OrderLineInput & { total: number })[] = [];
  for (const l of lines) {
    if (!(l.qtyBase > 0)) throw new ValidationError('Quantity must be more than zero');
    const v = await w.tx.get<{ base_unit: BaseUnit }>('SELECT base_unit FROM product_variants WHERE id = ?', [l.variantId]);
    if (!v) throw new ValidationError('Product not found on this phone');
    out.push({ ...l, total: lineTotal(l.qtyBase, l.ratePaise, l.rateUnit, v.base_unit) - (l.discountPaise ?? 0) });
  }
  return out;
}

/**
 * New wholesale order (PRD §11.1). Works fully offline. Saving never moves stock:
 * confirmed orders only *reserve* it (derived), stock moves when loaded on a vehicle.
 */
export async function createOrder(
  store: LocalStore,
  input: {
    retailerId: string;
    lines: OrderLineInput[];
    status?: 'DRAFT' | 'CONFIRMED';
    discountPaise?: number;
    notes?: string;
    parentOrderId?: string | null;
  },
): Promise<{ orderId: string; number: string }> {
  return store.write((w) => createOrderInTx(w, input));
}

export async function createOrderInTx(
  w: Writer,
  input: { retailerId: string; lines: OrderLineInput[]; status?: OrderStatus; discountPaise?: number; notes?: string; parentOrderId?: string | null },
) {
  if (input.lines.length === 0) throw new ValidationError('Add at least one product');
  const retailer = await w.tx.get<{ area_id: string | null }>('SELECT area_id FROM retailers WHERE id = ?', [input.retailerId]);
  if (!retailer) throw new ValidationError('Retailer not found on this phone');
  const status = input.status ?? 'CONFIRMED';
  const priced = await priceLines(w, input.lines);
  const subtotal = priced.reduce((a, l) => a + l.total, 0);
  const number = await w.nextNumber('ORD');
  const orderId = await w.create('sales_orders', {
    number,
    retailer_id: input.retailerId,
    area_id: retailer.area_id,
    rep_user_id: w.session.userId,
    status,
    order_date: w.nowIso(),
    parent_order_id: input.parentOrderId ?? null,
    subtotal_paise: subtotal,
    discount_paise: input.discountPaise ?? 0,
    total_paise: subtotal - (input.discountPaise ?? 0),
    notes: input.notes ?? null,
  });
  for (const l of priced) {
    await w.create('sales_order_items', {
      order_id: orderId,
      variant_id: l.variantId,
      qty_base: l.qtyBase,
      rate_paise: l.ratePaise,
      rate_unit: l.rateUnit,
      discount_paise: l.discountPaise ?? 0,
      line_total_paise: l.total,
    });
  }
  await w.insert('order_events', {
    order_id: orderId,
    action: input.parentOrderId ? 'BACKORDER_CREATED' : 'CREATED',
    to_status: status,
    payload: { lines: priced.map((l) => ({ v: l.variantId, q: l.qtyBase, r: l.ratePaise })) },
  });
  return { orderId, number };
}

/**
 * Edit an order's lines while it is still editable (PRD §11.4). Every change is written
 * to order_events (and rate changes to rate_changes) so the full history stays auditable.
 */
export async function editOrderLines(
  store: LocalStore,
  orderId: string,
  lines: (OrderLineInput & { itemId?: string })[],
  reason?: string,
) {
  return store.write(async (w) => {
    const order = await w.tx.get<{ status: OrderStatus; discount_paise: number }>('SELECT status, discount_paise FROM sales_orders WHERE id = ?', [orderId]);
    if (!order) throw new ValidationError('Order not found');
    if (!ORDER_EDITABLE.includes(order.status)) {
      throw new ValidationError('This order is already out for delivery. Change it on the delivery bill instead.');
    }
    const existing = await w.tx.all<{ id: string; variant_id: string; qty_base: number; rate_paise: number; is_removed: number }>(
      'SELECT id, variant_id, qty_base, rate_paise, is_removed FROM sales_order_items WHERE order_id = ?',
      [orderId],
    );
    const priced = await priceLines(w, lines);
    const diff: unknown[] = [];
    const keep = new Set<string>();
    for (let k = 0; k < priced.length; k++) {
      const l = priced[k];
      const itemId = lines[k].itemId;
      const ex = itemId ? existing.find((e) => e.id === itemId) : undefined;
      if (ex) {
        keep.add(ex.id);
        if (ex.qty_base !== l.qtyBase || ex.rate_paise !== l.ratePaise || ex.is_removed) {
          diff.push({ item: ex.id, qty: [ex.qty_base, l.qtyBase], rate: [ex.rate_paise, l.ratePaise] });
          await w.update('sales_order_items', ex.id, {
            qty_base: l.qtyBase,
            rate_paise: l.ratePaise,
            rate_unit: l.rateUnit,
            discount_paise: l.discountPaise ?? 0,
            line_total_paise: l.total,
            is_removed: false,
          });
          if (ex.rate_paise !== l.ratePaise) {
            await w.insert('rate_changes', { order_item_id: ex.id, old_rate_paise: ex.rate_paise, new_rate_paise: l.ratePaise, reason: reason || 'Order edited' });
          }
        }
      } else {
        const id = await w.create('sales_order_items', {
          order_id: orderId,
          variant_id: l.variantId,
          qty_base: l.qtyBase,
          rate_paise: l.ratePaise,
          rate_unit: l.rateUnit,
          discount_paise: l.discountPaise ?? 0,
          line_total_paise: l.total,
        });
        diff.push({ added: id, v: l.variantId, qty: l.qtyBase });
      }
    }
    for (const ex of existing) {
      if (!keep.has(ex.id) && !ex.is_removed) {
        await w.update('sales_order_items', ex.id, { is_removed: true });
        diff.push({ removed: ex.id });
      }
    }
    const subtotal = priced.reduce((a, l) => a + l.total, 0);
    await w.update('sales_orders', orderId, { subtotal_paise: subtotal, total_paise: subtotal - order.discount_paise });
    await w.insert('order_events', { order_id: orderId, action: 'EDITED', payload: { diff }, reason: reason ?? null });
    await w.audit('order.edit', 'sales_orders', orderId, { after: diff, reason });
  });
}

export async function transitionOrderInTx(w: Writer, orderId: string, to: OrderStatus, extra: Record<string, unknown> = {}, reason?: string) {
  const o = await w.tx.get<{ status: OrderStatus }>('SELECT status FROM sales_orders WHERE id = ?', [orderId]);
  if (!o) throw new ValidationError('Order not found');
  if (o.status === to && Object.keys(extra).length === 0) return;
  if (!canTransition('sales_orders', o.status, to)) throw new ValidationError(`Order cannot move from ${o.status} to ${to}`);
  await w.update('sales_orders', orderId, { status: to, ...extra, ...(to === 'CANCELLED' ? { cancel_reason: reason ?? null } : {}) });
  await w.insert('order_events', { order_id: orderId, action: 'STATUS', from_status: o.status, to_status: to, reason: reason ?? null });
}

export async function transitionOrder(store: LocalStore, orderId: string, to: OrderStatus, reason?: string) {
  if (to === 'CANCELLED' && !reason?.trim()) throw new ValidationError('Please give a reason for cancelling');
  return store.write(async (w) => {
    await transitionOrderInTx(w, orderId, to, {}, reason);
    if (to === 'CANCELLED') await w.audit('order.cancel', 'sales_orders', orderId, { reason });
  });
}

export interface OrderListRow {
  id: string;
  number: string;
  status: OrderStatus;
  retailer_id: string;
  shop_name: string;
  area_name: string | null;
  area_id: string | null;
  total_paise: number;
  items: number;
  order_date: string;
  rep_name: string | null;
  pending_sync: number;
}

export async function listOrders(
  store: LocalStore,
  f: { statuses?: OrderStatus[]; areaIds?: string[]; retailerId?: string; mine?: boolean; search?: string } = {},
): Promise<OrderListRow[]> {
  const where: string[] = ['1=1'];
  const params: string[] = [];
  if (f.statuses?.length) (where.push(`o.status IN (${f.statuses.map(() => '?').join(',')})`), params.push(...f.statuses));
  if (f.areaIds?.length) (where.push(`o.area_id IN (${f.areaIds.map(() => '?').join(',')})`), params.push(...f.areaIds));
  if (f.retailerId) (where.push('o.retailer_id = ?'), params.push(f.retailerId));
  if (f.mine || !store.can('orders.view_all')) (where.push('o.rep_user_id = ?'), params.push(store.session.userId));
  if (f.search?.trim()) {
    const q = `%${f.search.trim().toLowerCase()}%`;
    where.push('(lower(r.shop_name) LIKE ? OR lower(o.number) LIKE ?)');
    params.push(q, q);
  }
  return store.db.all<OrderListRow>(
    `SELECT o.id, o.number, o.status, o.retailer_id, r.shop_name, a.name AS area_name, o.area_id, o.total_paise, o.order_date,
            (SELECT COUNT(*) FROM sales_order_items i WHERE i.order_id = o.id AND i.is_removed = 0) AS items,
            m.display_name AS rep_name,
            (SELECT COUNT(*) FROM sync_ops s WHERE s.entity_id = o.id AND s.status IN ('pending','sent')) AS pending_sync
       FROM sales_orders o JOIN retailers r ON r.id = o.retailer_id
       LEFT JOIN areas a ON a.id = o.area_id
       LEFT JOIN business_memberships m ON m.user_id = o.rep_user_id
      WHERE ${where.join(' AND ')}
      ORDER BY o.order_date DESC`,
    params,
  );
}

export async function getOrder(store: LocalStore, orderId: string) {
  const order = await store.db.get<OrderListRow & { notes: string | null; discount_paise: number; subtotal_paise: number; trip_id: string | null; parent_order_id: string | null; cancel_reason: string | null }>(
    `SELECT o.*, r.shop_name, a.name AS area_name, m.display_name AS rep_name, 0 AS items, 0 AS pending_sync
       FROM sales_orders o JOIN retailers r ON r.id = o.retailer_id
       LEFT JOIN areas a ON a.id = o.area_id
       LEFT JOIN business_memberships m ON m.user_id = o.rep_user_id
      WHERE o.id = ?`,
    [orderId],
  );
  if (!order) return undefined;
  const lines = await store.db.all<{
    id: string;
    variant_id: string;
    product_name: string;
    variant_name: string;
    base_unit: BaseUnit;
    qty_base: number;
    rate_paise: number;
    rate_unit: string;
    line_total_paise: number;
  }>(
    `SELECT i.id, i.variant_id, p.name AS product_name, v.name AS variant_name, v.base_unit, i.qty_base, i.rate_paise, i.rate_unit, i.line_total_paise
       FROM sales_order_items i JOIN product_variants v ON v.id = i.variant_id JOIN products p ON p.id = v.product_id
      WHERE i.order_id = ? AND i.is_removed = 0 ORDER BY p.name`,
    [orderId],
  );
  const events = await store.db.all<{ id: string; action: string; from_status: string | null; to_status: string | null; reason: string | null; created_at: string; by_name: string | null }>(
    `SELECT e.id, e.action, e.from_status, e.to_status, e.reason, e.created_at, m.display_name AS by_name
       FROM order_events e LEFT JOIN business_memberships m ON m.user_id = e.created_by
      WHERE e.order_id = ? ORDER BY e.created_at, e.id`,
    [orderId],
  );
  return { order, lines, events };
}

/** "Repeat last order": lines of the retailer's most recent order. */
export async function lastOrderLines(store: LocalStore, retailerId: string): Promise<OrderLineInput[]> {
  const last = await store.db.get<{ id: string }>(
    `SELECT id FROM sales_orders WHERE retailer_id = ? AND status <> 'CANCELLED' AND parent_order_id IS NULL ORDER BY order_date DESC LIMIT 1`,
    [retailerId],
  );
  if (!last) return [];
  return store.db.all<OrderLineInput>(
    `SELECT variant_id AS variantId, qty_base AS qtyBase, rate_paise AS ratePaise, rate_unit AS rateUnit
       FROM sales_order_items WHERE order_id = ? AND is_removed = 0`,
    [last.id],
  );
}
