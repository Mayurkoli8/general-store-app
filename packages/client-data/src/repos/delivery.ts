import {
  ORDER_DELIVERABLE,
  computeLoadingSheet,
  ledgerSides,
  shortages,
  summarizeBill,
  type BaseUnit,
  type DeliveryOutcome,
  type LoadingRow,
  type RemainderAction,
  type TripStatus,
} from '@mm/core';
import type { LocalStore, Writer } from '../store';
import { ValidationError } from '../store';
import { addMovement, defaultStoreId, onHand, transfer } from './stock';
import { createOrderInTx, transitionOrderInTx } from './orders';
import { insertPayment, type PaymentMode } from './payments';
import { partyBalancePaise } from './parties';

const DELIVERABLE_SQL = ORDER_DELIVERABLE.map((s) => `'${s}'`).join(',');

// ───────── Planning: village-wise grouping (PRD §12.1–12.2) ─────────

export interface VillageGroup {
  area_id: string | null;
  area_name: string;
  orders: { id: string; number: string; shop_name: string; retailer_id: string; total_paise: number; status: string }[];
  totalPaise: number;
}

/** All deliverable orders, grouped by village. Used by "Create trip". */
export async function deliverableByVillage(store: LocalStore, areaIds?: string[]): Promise<VillageGroup[]> {
  const params: string[] = [];
  let areaFilter = '';
  if (areaIds?.length) {
    areaFilter = `AND o.area_id IN (${areaIds.map(() => '?').join(',')})`;
    params.push(...areaIds);
  }
  const rows = await store.db.all<{ id: string; number: string; shop_name: string; retailer_id: string; total_paise: number; status: string; area_id: string | null; area_name: string | null }>(
    `SELECT o.id, o.number, r.shop_name, o.retailer_id, o.total_paise, o.status, o.area_id, a.name AS area_name
       FROM sales_orders o JOIN retailers r ON r.id = o.retailer_id LEFT JOIN areas a ON a.id = o.area_id
      WHERE o.status IN (${DELIVERABLE_SQL}) AND o.trip_id IS NULL ${areaFilter}
      ORDER BY a.name, r.shop_name`,
    params,
  );
  const groups = new Map<string, VillageGroup>();
  for (const r of rows) {
    const key = r.area_id ?? '';
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { area_id: r.area_id, area_name: r.area_name ?? 'No village', orders: [], totalPaise: 0 }));
    g.orders.push({ id: r.id, number: r.number, shop_name: r.shop_name, retailer_id: r.retailer_id, total_paise: r.total_paise, status: r.status });
    g.totalPaise += r.total_paise;
  }
  return [...groups.values()];
}

/** Aggregated product requirement for a set of orders (preview before creating a trip). */
export async function requiredForOrders(store: LocalStore, orderIds: string[]) {
  if (orderIds.length === 0) return [];
  const lines = await store.db.all<{ variant_id: string; qty_base: number }>(
    `SELECT variant_id, qty_base FROM sales_order_items WHERE is_removed = 0 AND order_id IN (${orderIds.map(() => '?').join(',')})`,
    orderIds,
  );
  const storeId = await defaultStoreId(store);
  const stock: Record<string, number> = {};
  for (const l of lines) if (stock[l.variant_id] === undefined) stock[l.variant_id] = await onHand(store.db, l.variant_id, storeId);
  return withNames(store, computeLoadingSheet(lines, stock));
}

async function withNames(store: LocalStore, rows: LoadingRow[]) {
  if (rows.length === 0) return [];
  const names = await store.db.all<{ id: string; product_name: string; variant_name: string; base_unit: BaseUnit }>(
    `SELECT v.id, p.name AS product_name, v.name AS variant_name, v.base_unit FROM product_variants v JOIN products p ON p.id = v.product_id
      WHERE v.id IN (${rows.map(() => '?').join(',')})`,
    rows.map((r) => r.variant_id),
  );
  const byId = new Map(names.map((n) => [n.id, n]));
  return rows
    .map((r) => ({ ...r, ...byId.get(r.variant_id)! }))
    .sort((a, b) => a.product_name.localeCompare(b.product_name));
}

export async function createTrip(
  store: LocalStore,
  input: { tripDate: string; vehicleLocationId: string; driverUserId?: string | null; areaIds: string[]; orderIds: string[]; notes?: string },
): Promise<{ tripId: string; number: string }> {
  if (input.orderIds.length === 0) throw new ValidationError('Select at least one order for this trip');
  return store.write(async (w) => {
    const number = await w.nextNumber('TRP');
    const tripId = await w.create('delivery_trips', {
      number,
      trip_date: input.tripDate,
      area_ids: input.areaIds,
      vehicle_location_id: input.vehicleLocationId,
      driver_user_id: input.driverUserId ?? null,
      status: 'PLANNED',
      notes: input.notes ?? null,
    });
    const required = new Map<string, number>();
    for (const orderId of input.orderIds) {
      const o = await w.tx.get<{ retailer_id: string; status: string; trip_id: string | null }>(
        'SELECT retailer_id, status, trip_id FROM sales_orders WHERE id = ?',
        [orderId],
      );
      if (!o) throw new ValidationError('Order not found');
      if (o.trip_id) throw new ValidationError('An order is already on another trip');
      await transitionOrderInTx(w, orderId, 'ASSIGNED_TO_DELIVERY', { trip_id: tripId });
      await w.create('delivery_bills', {
        number: await w.nextNumber('BIL'),
        trip_id: tripId,
        order_id: orderId,
        retailer_id: o.retailer_id,
        status: 'PENDING',
      });
      const lines = await w.tx.all<{ variant_id: string; qty_base: number }>(
        'SELECT variant_id, qty_base FROM sales_order_items WHERE order_id = ? AND is_removed = 0',
        [orderId],
      );
      for (const l of lines) required.set(l.variant_id, (required.get(l.variant_id) ?? 0) + l.qty_base);
    }
    for (const [variantId, qty] of required) {
      await w.create('trip_loading', { trip_id: tripId, variant_id: variantId, required_qty_base: qty, loaded_qty_base: 0 });
    }
    await w.audit('trip.create', 'delivery_trips', tripId, { after: { number, orders: input.orderIds.length } });
    return { tripId, number };
  });
}

export async function listTrips(store: LocalStore, f: { statuses?: TripStatus[]; mine?: boolean } = {}) {
  const where: string[] = ['1=1'];
  const params: string[] = [];
  if (f.statuses?.length) (where.push(`t.status IN (${f.statuses.map(() => '?').join(',')})`), params.push(...f.statuses));
  if (f.mine || !store.can('delivery.plan')) (where.push('t.driver_user_id = ?'), params.push(store.session.userId));
  return store.db.all<{
    id: string;
    number: string;
    trip_date: string;
    status: TripStatus;
    vehicle_name: string;
    driver_name: string | null;
    area_ids: string;
    bills: number;
    done: number;
    total_paise: number;
  }>(
    `SELECT t.id, t.number, t.trip_date, t.status, l.name AS vehicle_name, m.display_name AS driver_name, t.area_ids,
            (SELECT COUNT(*) FROM delivery_bills b WHERE b.trip_id = t.id) AS bills,
            (SELECT COUNT(*) FROM delivery_bills b WHERE b.trip_id = t.id AND b.status <> 'PENDING') AS done,
            (SELECT COALESCE(SUM(o.total_paise), 0) FROM sales_orders o JOIN delivery_bills b ON b.order_id = o.id WHERE b.trip_id = t.id) AS total_paise
       FROM delivery_trips t JOIN stock_locations l ON l.id = t.vehicle_location_id
       LEFT JOIN business_memberships m ON m.user_id = t.driver_user_id
      WHERE ${where.join(' AND ')} ORDER BY t.trip_date DESC, t.number DESC`,
    params,
  );
}

async function getTripRow(db: LocalStore['db'], tripId: string) {
  const t = await db.get<{ id: string; number: string; status: TripStatus; vehicle_location_id: string; trip_date: string; area_ids: string; driver_user_id: string | null }>(
    'SELECT id, number, status, vehicle_location_id, trip_date, area_ids, driver_user_id FROM delivery_trips WHERE id = ?',
    [tripId],
  );
  if (!t) throw new ValidationError('Trip not found');
  return t;
}

// ───────── Loading (PRD §12.3–12.4, §13) ─────────

export async function loadingSheet(store: LocalStore, tripId: string) {
  const trip = await getTripRow(store.db, tripId);
  const storeId = await defaultStoreId(store);
  const rows = await store.db.all<{ id: string; variant_id: string; required_qty_base: number; loaded_qty_base: number; is_unavailable: number }>(
    'SELECT id, variant_id, required_qty_base, loaded_qty_base, is_unavailable FROM trip_loading WHERE trip_id = ?',
    [tripId],
  );
  const stock: Record<string, number> = {};
  const loaded: Record<string, { qty: number; unavailable?: boolean }> = {};
  for (const r of rows) {
    stock[r.variant_id] = await onHand(store.db, r.variant_id, storeId);
    if (trip.status !== 'PLANNED') loaded[r.variant_id] = { qty: r.loaded_qty_base, unavailable: !!r.is_unavailable };
  }
  const sheet = computeLoadingSheet(
    rows.map((r) => ({ variant_id: r.variant_id, qty_base: r.required_qty_base })),
    stock,
    loaded,
  );
  return { trip, rows: await withNames(store, sheet) };
}

/**
 * Confirm what went into the vehicle. Moves stock Store → Vehicle (two linked movements per product).
 * If anything is short, the user must acknowledge the shortages first (PRD §12.4).
 */
export async function confirmLoading(
  store: LocalStore,
  tripId: string,
  loaded: Record<string, { qty: number; unavailable?: boolean }>,
  acknowledgeShortages = false,
): Promise<{ shortages: LoadingRow[] }> {
  const storeId = await defaultStoreId(store);
  return store.write(async (w) => {
    const trip = await getTripRow(w.tx, tripId);
    if (trip.status !== 'PLANNED') throw new ValidationError('This trip is already loaded');
    const rows = await w.tx.all<{ id: string; variant_id: string; required_qty_base: number }>(
      'SELECT id, variant_id, required_qty_base FROM trip_loading WHERE trip_id = ?',
      [tripId],
    );
    const stock: Record<string, number> = {};
    for (const r of rows) stock[r.variant_id] = await onHand(w.tx, r.variant_id, storeId);
    const sheet = computeLoadingSheet(
      rows.map((r) => ({ variant_id: r.variant_id, qty_base: r.required_qty_base })),
      stock,
      loaded,
    );
    const short = shortages(sheet);
    if (short.length > 0 && !acknowledgeShortages) {
      throw new ValidationError(`${short.length} product(s) are short. Acknowledge the shortages to continue.`);
    }
    for (const r of rows) {
      const entry = loaded[r.variant_id];
      const qty = entry?.unavailable ? 0 : Math.max(0, entry?.qty ?? 0);
      if (qty > 0) {
        await transfer(w, { variantId: r.variant_id, fromId: storeId, toId: trip.vehicle_location_id, qtyBase: qty, refType: 'trip_load', refId: tripId });
      }
      await w.update('trip_loading', r.id, { loaded_qty_base: qty, is_unavailable: !!entry?.unavailable });
    }
    await w.update('delivery_trips', tripId, {
      status: 'LOADED',
      shortages_acknowledged_at: short.length > 0 ? w.nowIso() : null,
    });
    await w.audit('trip.load', 'delivery_trips', tripId, { after: { shortages: short.map((s) => ({ v: s.variant_id, short: s.shortage })) } });
    return { shortages: short };
  });
}

export async function startTrip(store: LocalStore, tripId: string) {
  return store.write(async (w) => {
    await w.update('delivery_trips', tripId, { status: 'IN_PROGRESS', started_at: w.nowIso() });
  });
}

/** Stock currently in the vehicle for this trip's products. */
export async function vehicleStock(store: LocalStore, tripId: string) {
  const trip = await getTripRow(store.db, tripId);
  const rows = await store.db.all<{ variant_id: string; qty: number }>(
    `SELECT variant_id, SUM(qty_delta_base) AS qty FROM stock_movements WHERE location_id = ? GROUP BY variant_id HAVING qty <> 0`,
    [trip.vehicle_location_id],
  );
  const named = await withNames(
    store,
    rows.map((r) => ({ variant_id: r.variant_id, required: 0, inStore: 0, loaded: r.qty, remaining: 0, shortage: 0, unavailable: false })),
  );
  return named.map((r) => ({ variant_id: r.variant_id, product_name: r.product_name, variant_name: r.variant_name, base_unit: r.base_unit, qty: r.loaded }));
}

// ───────── Running the trip (PRD §12.5–12.8) ─────────

export async function tripBills(store: LocalStore, tripId: string) {
  return store.db.all<{
    id: string;
    number: string;
    status: string;
    order_id: string;
    retailer_id: string;
    shop_name: string;
    phone: string | null;
    area_name: string | null;
    order_total_paise: number;
    delivered_total_paise: number;
    collected_paise: number;
  }>(
    `SELECT b.id, b.number, b.status, b.order_id, b.retailer_id, r.shop_name, r.phone, a.name AS area_name,
            o.total_paise AS order_total_paise, b.delivered_total_paise,
            COALESCE((SELECT SUM(amount_paise) FROM payments p WHERE p.bill_id = b.id), 0) AS collected_paise
       FROM delivery_bills b JOIN sales_orders o ON o.id = b.order_id JOIN retailers r ON r.id = b.retailer_id
       LEFT JOIN areas a ON a.id = r.area_id
      WHERE b.trip_id = ? ORDER BY a.name, r.shop_name`,
    [tripId],
  );
}

export async function getBill(store: LocalStore, billId: string) {
  const bill = await store.db.get<{
    id: string;
    number: string;
    status: string;
    trip_id: string;
    order_id: string;
    order_number: string;
    retailer_id: string;
    shop_name: string;
    owner_name: string | null;
    phone: string | null;
    address: string | null;
    area_name: string | null;
    finalized_at: string | null;
    delivered_total_paise: number;
    discount_paise: number;
    order_discount_paise: number;
  }>(
    `SELECT b.id, b.number, b.status, b.trip_id, b.order_id, o.number AS order_number, b.retailer_id, r.shop_name, r.owner_name, r.phone, r.address,
            a.name AS area_name, b.finalized_at, b.delivered_total_paise, b.discount_paise, o.discount_paise AS order_discount_paise
       FROM delivery_bills b JOIN sales_orders o ON o.id = b.order_id JOIN retailers r ON r.id = b.retailer_id
       LEFT JOIN areas a ON a.id = r.area_id WHERE b.id = ?`,
    [billId],
  );
  if (!bill) return undefined;
  const lines = await store.db.all<{
    order_item_id: string;
    variant_id: string;
    product_name: string;
    variant_name: string;
    base_unit: BaseUnit;
    qty_base: number;
    rate_paise: number;
    rate_unit: string;
    delivered_qty_base: number | null;
    final_rate_paise: number | null;
    outcome: string | null;
    line_total_paise: number | null;
  }>(
    `SELECT i.id AS order_item_id, i.variant_id, p.name AS product_name, v.name AS variant_name, v.base_unit, i.qty_base, i.rate_paise, i.rate_unit,
            d.delivered_qty_base, d.final_rate_paise, d.outcome, d.line_total_paise
       FROM sales_order_items i JOIN product_variants v ON v.id = i.variant_id JOIN products p ON p.id = v.product_id
       LEFT JOIN delivery_items d ON d.order_item_id = i.id AND d.bill_id = ?
      WHERE i.order_id = ? AND i.is_removed = 0 ORDER BY p.name`,
    [billId, bill.order_id],
  );
  const previousBalance = await partyBalancePaise(store, 'RETAILER', bill.retailer_id);
  return { bill, lines, previousBalance };
}

export interface DeliveryLineEntry {
  orderItemId: string;
  deliveredQtyBase: number;
  outcome?: DeliveryOutcome;
  remainderAction?: RemainderAction;
  finalRatePaise?: number;
  rateChangeReason?: string;
}

/**
 * Finalize delivery at the shop (PRD §12.6–12.8, scenario 5). In one transaction:
 * delivered quantities leave the vehicle, the bill is frozen at the delivered value,
 * the retailer ledger is debited, any payment is credited, rate changes are audited,
 * and undelivered remainders are backordered or cancelled. The original order is never altered.
 */
export async function finalizeDelivery(
  store: LocalStore,
  billId: string,
  input: {
    lines: DeliveryLineEntry[];
    discountPaise?: number;
    payment?: { amountPaise: number; mode: PaymentMode; referenceNo?: string } | null;
    note?: string;
  },
) {
  const data = await getBill(store, billId);
  if (!data) throw new ValidationError('Bill not found');
  const { bill, lines } = data;
  if (bill.finalized_at) throw new ValidationError('This bill is already finalized');
  return store.write(async (w) => {
    const trip = await getTripRow(w.tx, bill.trip_id);
    if (trip.status === 'PLANNED') throw new ValidationError('Load the vehicle before delivering');
    if (trip.status === 'CLOSED' || trip.status === 'CANCELLED') throw new ValidationError('This trip is closed');
    if (trip.status === 'LOADED') await w.update('delivery_trips', trip.id, { status: 'IN_PROGRESS', started_at: w.nowIso() });

    const byItem = new Map(input.lines.map((l) => [l.orderItemId, l]));
    const summary = summarizeBill(
      lines.map((l) => {
        const e = byItem.get(l.order_item_id);
        return {
          orderItemId: l.order_item_id,
          variantId: l.variant_id,
          baseUnit: l.base_unit,
          rateUnit: l.rate_unit,
          orderedQtyBase: l.qty_base,
          deliveredQtyBase: e ? e.deliveredQtyBase : l.qty_base,
          originalRatePaise: l.rate_paise,
          finalRatePaise: e?.finalRatePaise,
          outcome: e?.outcome,
          remainderAction: e?.remainderAction,
          rateChangeReason: e?.rateChangeReason,
        };
      }),
      input.discountPaise ?? 0,
    );

    for (const r of summary.lines) {
      const src = lines.find((l) => l.order_item_id === r.orderItemId)!;
      const entry = byItem.get(r.orderItemId);
      const itemId = await w.insert('delivery_items', {
        bill_id: billId,
        order_item_id: r.orderItemId,
        variant_id: r.variantId,
        ordered_qty_base: r.orderedQtyBase,
        delivered_qty_base: r.deliveredQtyBase,
        outcome: r.outcome,
        remainder_action: r.remainderAction,
        original_rate_paise: r.originalRatePaise,
        final_rate_paise: r.finalRatePaise,
        rate_unit: src.rate_unit,
        line_total_paise: r.lineTotalPaise,
        reason: entry?.rateChangeReason ?? null,
      });
      if (r.rateChanged) {
        await w.insert('rate_changes', {
          delivery_item_id: itemId,
          order_item_id: r.orderItemId,
          old_rate_paise: r.originalRatePaise,
          new_rate_paise: r.finalRatePaise,
          reason: entry!.rateChangeReason!,
        });
        await w.audit('rate.change', 'delivery_items', itemId, {
          before: { rate: r.originalRatePaise },
          after: { rate: r.finalRatePaise },
          reason: entry!.rateChangeReason,
        });
      }
      if (r.deliveredQtyBase > 0) {
        await addMovement(w, {
          variantId: r.variantId,
          locationId: trip.vehicle_location_id,
          qtyDeltaBase: -r.deliveredQtyBase,
          type: 'WHOLESALE_DELIVERY',
          refType: 'delivery_bill',
          refId: billId,
        });
      }
    }

    await w.update('delivery_bills', billId, {
      status: summary.billStatus,
      gross_paise: summary.grossPaise,
      discount_paise: summary.discountPaise,
      delivered_total_paise: summary.totalPaise,
      note: input.note ?? null,
      finalized_at: w.nowIso(),
    });

    if (summary.totalPaise > 0) {
      await w.insert('ledger_entries', {
        party_type: 'RETAILER',
        party_id: bill.retailer_id,
        ...ledgerSides('DELIVERY_BILL', summary.totalPaise),
        source_type: 'DELIVERY_BILL',
        source_id: billId,
        occurred_at: w.nowIso(),
        narration: `Bill ${bill.number}`,
      });
    }
    if (input.payment && input.payment.amountPaise > 0) {
      await insertPayment(w, {
        partyType: 'RETAILER',
        partyId: bill.retailer_id,
        direction: 'IN',
        amountPaise: input.payment.amountPaise,
        mode: input.payment.mode,
        referenceNo: input.payment.referenceNo,
        tripId: bill.trip_id,
        billId,
      });
    }

    // Order status. When nothing was delivered but items are backordered, the order goes back to the queue.
    const extra = summary.orderStatus === 'READY_FOR_DELIVERY' ? { trip_id: null } : {};
    await transitionOrderInTx(w, bill.order_id, summary.orderStatus, extra, summary.orderStatus === 'CANCELLED' ? 'Not delivered' : undefined);

    let backorderId: string | null = null;
    if (summary.backorderLines.length > 0) {
      const created = await createOrderInTx(w, {
        retailerId: bill.retailer_id,
        parentOrderId: bill.order_id,
        status: 'CONFIRMED',
        notes: `Backorder of ${bill.order_number}`,
        lines: summary.backorderLines.map((r) => {
          const src = lines.find((l) => l.order_item_id === r.orderItemId)!;
          return { variantId: r.variantId, qtyBase: r.remainderQtyBase, ratePaise: r.originalRatePaise, rateUnit: src.rate_unit };
        }),
      });
      backorderId = created.orderId;
    }
    await w.audit('bill.finalize', 'delivery_bills', billId, {
      after: { status: summary.billStatus, total: summary.totalPaise, payment: input.payment?.amountPaise ?? 0, backorderId },
    });
    return { summary, backorderId };
  });
}

// ───────── Closing the trip (PRD §12.9) ─────────

export async function tripSummary(store: LocalStore, tripId: string) {
  const bills = await tripBills(store, tripId);
  const loading = await store.db.all<{ variant_id: string; loaded_qty_base: number }>(
    'SELECT variant_id, loaded_qty_base FROM trip_loading WHERE trip_id = ?',
    [tripId],
  );
  const payments = await store.db.all<{ mode: string; total: number }>(
    `SELECT mode, SUM(amount_paise) AS total FROM payments WHERE trip_id = ? AND direction = 'IN' GROUP BY mode`,
    [tripId],
  );
  const remaining = await vehicleStock(store, tripId);
  const pendingBalance = bills.reduce((a, b) => a + Math.max(0, b.delivered_total_paise - b.collected_paise), 0);
  return {
    assigned: bills.length,
    delivered: bills.filter((b) => b.status === 'DELIVERED').length,
    partial: bills.filter((b) => b.status === 'PARTIAL').length,
    undelivered: bills.filter((b) => b.status === 'NOT_DELIVERED' || b.status === 'PENDING').length,
    pending: bills.filter((b) => b.status === 'PENDING').length,
    loadedItems: loading.filter((l) => l.loaded_qty_base > 0).length,
    deliveredValuePaise: bills.reduce((a, b) => a + b.delivered_total_paise, 0),
    collectedByMode: payments,
    collectedPaise: payments.reduce((a, p) => a + p.total, 0),
    pendingBalancePaise: pendingBalance,
    remaining,
  };
}

/**
 * Close the trip: confirmed returned goods go back to the store (Vehicle → Store),
 * and orders whose bills were never delivered go back to the delivery queue.
 * `returned` maps variant → quantity the store confirms it received back. Omitted = everything left.
 */
export async function closeTrip(store: LocalStore, tripId: string, returned?: Record<string, number>) {
  const storeId = await defaultStoreId(store);
  const remaining = await vehicleStock(store, tripId);
  return store.write(async (w) => {
    const trip = await getTripRow(w.tx, tripId);
    if (trip.status !== 'LOADED' && trip.status !== 'IN_PROGRESS') throw new ValidationError('Only a loaded trip can be closed');
    for (const r of remaining) {
      const qty = returned ? Math.min(r.qty, returned[r.variant_id] ?? 0) : r.qty;
      if (qty > 0) {
        await transfer(w, { variantId: r.variant_id, fromId: trip.vehicle_location_id, toId: storeId, qtyBase: qty, refType: 'trip_return', refId: tripId });
      }
      const tl = await w.tx.get<{ id: string }>('SELECT id FROM trip_loading WHERE trip_id = ? AND variant_id = ?', [tripId, r.variant_id]);
      if (tl && qty > 0) await w.update('trip_loading', tl.id, { returned_qty_base: qty });
    }
    const pending = await w.tx.all<{ id: string; order_id: string }>(
      `SELECT id, order_id FROM delivery_bills WHERE trip_id = ? AND status = 'PENDING'`,
      [tripId],
    );
    for (const b of pending) {
      await w.update('delivery_bills', b.id, { status: 'NOT_DELIVERED', finalized_at: w.nowIso(), note: 'Trip closed before delivery' });
      await transitionOrderInTx(w, b.order_id, 'READY_FOR_DELIVERY', { trip_id: null });
    }
    await w.update('delivery_trips', tripId, { status: 'CLOSED', closed_at: w.nowIso() });
    await w.audit('trip.close', 'delivery_trips', tripId, { after: { returned: remaining.length, undelivered: pending.length } });
  });
}
