import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ENTITIES, SYSTEM_ROLES, uuidv7, type SystemRoleCode } from '@mm/core';
import { openNodeDb } from '../src/node';
import {
  LocalStore,
  adjustStock,
  closeTrip,
  confirmLoading,
  createArea,
  createOrder,
  createProduct,
  createPurchase,
  createRetailer,
  createSupplier,
  createTrip,
  createVehicle,
  deliverableByVillage,
  editOrderLines,
  finalizeDelivery,
  getBill,
  getDashboard,
  getOrder,
  listStock,
  loadingSheet,
  migrate,
  movementHistory,
  partyBalancePaise,
  partyLedger,
  putRow,
  receivePurchase,
  recordPayment,
  recordRetailSale,
  reverseRetailSale,
  tripSummary,
  vehicleStock,
  type SqlDriver,
} from '../src';

const BIZ = uuidv7();

async function setup(role: SystemRoleCode = 'OWNER', db?: SqlDriver) {
  db ??= openNodeDb();
  await migrate(db);
  const storeLoc = { id: uuidv7(), business_id: BIZ, created_at: new Date().toISOString(), name: 'Main store', type: 'STORE', is_default: true, is_active: true, version: 1 };
  await putRow(db, ENTITIES.stock_locations, storeLoc);
  const store = new LocalStore(db, {
    businessId: BIZ,
    userId: uuidv7(),
    deviceId: uuidv7(),
    deviceCode: 'A1',
    permissions: new Set(SYSTEM_ROLES[role].permissions),
  });
  return { db, store, storeLocId: storeLoc.id };
}

async function seedCatalog(store: LocalStore) {
  const garam = await createProduct(store, {
    name: 'Garam Masala',
    source: 'IN_HOUSE',
    baseUnit: 'g',
    variants: [{ name: 'Loose', priceUnit: 'kg', retailPricePaise: 40000, wholesalePricePaise: 18000, minStockBase: 5000, openingStockBase: 20000 }],
  });
  const haldi = await createProduct(store, {
    name: 'Turmeric Powder',
    source: 'IN_HOUSE',
    baseUnit: 'g',
    variants: [{ name: 'Loose', priceUnit: 'kg', retailPricePaise: 30000, wholesalePricePaise: 15000, openingStockBase: 8000 }],
  });
  const badam = await createProduct(store, {
    name: 'Almonds',
    source: 'EXTERNAL',
    baseUnit: 'g',
    variants: [{ name: 'Loose', priceUnit: 'kg', retailPricePaise: 90000, wholesalePricePaise: 80000, barcode: '8901234567890' }],
  });
  return { garam: garam.variantIds[0], haldi: haldi.variantIds[0], badam: badam.variantIds[0] };
}

const stockOf = async (store: LocalStore, variantId: string) => (await listStock(store, { variantIds: [variantId] }))[0];

describe('products & inventory', () => {
  it('opening stock creates ledger movements; adjustments need a reason and keep history', async () => {
    const { store } = await setup();
    const v = await seedCatalog(store);
    expect((await stockOf(store, v.garam)).on_hand).toBe(20000);
    await expect(adjustStock(store, { variantId: v.garam, countedBase: 19500, reason: '' })).rejects.toThrow(/reason/);
    const r = await adjustStock(store, { variantId: v.garam, countedBase: 19500, reason: 'Physical count' });
    expect(r).toEqual({ before: 20000, after: 19500 });
    await adjustStock(store, { variantId: v.garam, deltaBase: 250, type: 'DAMAGED', reason: 'Packet torn' });
    const h = await movementHistory(store, v.garam);
    expect(h.rows.map((x) => [x.type, x.before, x.after])).toEqual([
      ['DAMAGED', 19500, 19250],
      ['ADJUSTMENT', 20000, 19500],
      ['OPENING_STOCK', 0, 20000],
    ]);
    expect(h.summary.damaged).toBe(250);
  });

  it('flags low and out of stock; finds products by barcode', async () => {
    const { store } = await setup();
    const v = await seedCatalog(store);
    await recordRetailSale(store, { lines: [{ variantId: v.garam, qtyBase: 16000 }] });
    expect((await listStock(store, { filter: 'LOW' })).map((r) => r.product_name)).toEqual(['Garam Masala']);
    expect((await listStock(store, { filter: 'OUT' })).map((r) => r.product_name)).toEqual(['Almonds']);
    expect((await listStock(store, { search: '8901234567890' }))[0].product_name).toBe('Almonds');
  });
});

describe('Scenario 6: retail stock-out', () => {
  it('deducts quantities without a customer invoice, and can be reversed', async () => {
    const { store } = await setup();
    const v = await seedCatalog(store);
    const sale = await recordRetailSale(store, {
      lines: [
        { variantId: v.garam, qtyBase: 2000, enteredUnit: 'kg' },
        { variantId: v.haldi, qtyBase: 500, enteredUnit: 'g' },
      ],
    });
    expect(sale.number).toBe('RS-A1-00001');
    expect(sale.totalPaise).toBe(0);
    expect((await stockOf(store, v.garam)).on_hand).toBe(18000);
    expect((await stockOf(store, v.haldi)).on_hand).toBe(7500);
    await reverseRetailSale(store, sale.saleId, 'Entered twice');
    expect((await stockOf(store, v.garam)).on_hand).toBe(20000);
    await expect(reverseRetailSale(store, sale.saleId, 'again')).rejects.toThrow(/already/);
  });

  it('bill mode prices lines', async () => {
    const { store } = await setup();
    const v = await seedCatalog(store);
    const sale = await recordRetailSale(store, { mode: 'BILL', lines: [{ variantId: v.garam, qtyBase: 1500, ratePaise: 40000, rateUnit: 'kg' }] });
    expect(sale.totalPaise).toBe(60000);
  });
});

describe('Scenario 7: purchase entry', () => {
  it('draft does not move stock; receipt increases stock and supplier balance', async () => {
    const { store } = await setup();
    const v = await seedCatalog(store);
    const supplierId = await createSupplier(store, { name: 'Jalgaon Dry Fruits' });
    const pid = await createPurchase(store, {
      supplierId,
      purchaseDate: '2026-12-08',
      lines: [{ variantId: v.badam, qtyBase: 10000, ratePaise: 70000, rateUnit: 'kg' }],
      chargesPaise: 5000,
    });
    expect((await stockOf(store, v.badam)).on_hand).toBe(0);
    expect(await partyBalancePaise(store, 'SUPPLIER', supplierId)).toBe(0);

    const itemId = (await store.db.get<{ id: string }>('SELECT id FROM purchase_items WHERE purchase_id = ?', [pid]))!.id;
    await receivePurchase(store, pid, { [itemId]: 4000 });
    expect((await stockOf(store, v.badam)).on_hand).toBe(4000);
    expect((await store.getRow<{ status: string }>('purchases', pid))!.status).toBe('PARTIALLY_RECEIVED');
    expect(await partyBalancePaise(store, 'SUPPLIER', supplierId)).toBe(280000);

    await receivePurchase(store, pid, 'ALL');
    expect((await stockOf(store, v.badam)).on_hand).toBe(10000);
    // ₹7,000 goods + ₹50 charges, total posted exactly once
    expect(await partyBalancePaise(store, 'SUPPLIER', supplierId)).toBe(705000);
    await recordPayment(store, { partyType: 'SUPPLIER', partyId: supplierId, direction: 'OUT', amountPaise: 500000, mode: 'BANK' });
    expect(await partyBalancePaise(store, 'SUPPLIER', supplierId)).toBe(205000);
  });
});

describe('Scenario 1: offline order collection survives restart', () => {
  it('order saved by a sales rep is still there after closing and reopening the DB', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mm-'));
    const path = join(dir, 'device.db');
    const db1 = openNodeDb(path);
    const owner = await setup('OWNER', db1);
    const v = await seedCatalog(owner.store);
    const areaId = await createArea(owner.store, { name: 'Savda', level: 'VILLAGE' });
    const retailerId = await createRetailer(owner.store, { shopName: 'Shop A', areaId });
    const rep = new LocalStore(db1, { ...owner.store.session, permissions: new Set(SYSTEM_ROLES.SALES_REP.permissions) });
    const { orderId, number } = await createOrder(rep, { retailerId, lines: [{ variantId: v.garam, qtyBase: 5000, ratePaise: 18000, rateUnit: 'kg' }] });
    expect(number).toBe('ORD-A1-00001');
    db1.close();

    const db2 = openNodeDb(path);
    await migrate(db2);
    const reopened = new LocalStore(db2, rep.session);
    const o = await getOrder(reopened, orderId);
    expect(o!.order.status).toBe('CONFIRMED');
    expect(o!.order.total_paise).toBe(90000);
    expect(o!.lines).toHaveLength(1);
    const pending = await db2.get<{ n: number }>(`SELECT COUNT(*) AS n FROM sync_ops WHERE status = 'pending'`);
    expect(pending!.n).toBeGreaterThan(0);
    db2.close();
  });

  it('sales rep cannot adjust stock or see other permissions', async () => {
    const { store } = await setup('SALES_REP');
    await expect(createProduct(store, { name: 'X', source: 'EXTERNAL', baseUnit: 'g', variants: [{ name: 'L', priceUnit: 'kg' }] })).rejects.toThrow(/permission/);
  });

  it('order edits are audited and confirmed orders reserve stock', async () => {
    const { store } = await setup();
    const v = await seedCatalog(store);
    const retailerId = await createRetailer(store, { shopName: 'Shop A' });
    const { orderId } = await createOrder(store, { retailerId, lines: [{ variantId: v.garam, qtyBase: 5000, ratePaise: 18000, rateUnit: 'kg' }] });
    expect((await stockOf(store, v.garam)).reserved).toBe(5000);
    expect((await stockOf(store, v.garam)).available).toBe(15000);
    const itemId = (await getOrder(store, orderId))!.lines[0].id;
    await editOrderLines(store, orderId, [{ itemId, variantId: v.garam, qtyBase: 6000, ratePaise: 17500, rateUnit: 'kg' }], 'Customer asked');
    const o = await getOrder(store, orderId);
    expect(o!.order.total_paise).toBe(105000);
    expect(o!.events.map((e) => e.action)).toEqual(['CREATED', 'EDITED']);
    const rc = await store.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM rate_changes');
    expect(rc!.n).toBe(1);
  });
});

describe('Scenarios 3–5: village delivery, loading, partial delivery', () => {
  it('runs a full Savda trip end to end', async () => {
    const { store, storeLocId } = await setup();
    const v = await seedCatalog(store);
    const savda = await createArea(store, { name: 'Savda', level: 'VILLAGE' });
    const parangaon = await createArea(store, { name: 'Parangaon', level: 'VILLAGE' });
    const shopA = await createRetailer(store, { shopName: 'Shop A', areaId: savda, openingBalancePaise: 200000 });
    const shopB = await createRetailer(store, { shopName: 'Shop B', areaId: savda });
    const shopC = await createRetailer(store, { shopName: 'Shop C', areaId: parangaon });
    const line = (variantId: string, kg: number, rate: number) => ({ variantId, qtyBase: kg * 1000, ratePaise: rate, rateUnit: 'kg' });

    const oA = await createOrder(store, { retailerId: shopA, lines: [line(v.garam, 5, 18000), line(v.haldi, 10, 15000), line(v.badam, 2, 80000)] });
    const oB = await createOrder(store, { retailerId: shopB, lines: [line(v.garam, 7, 18000)] });
    await createOrder(store, { retailerId: shopC, lines: [line(v.garam, 1, 18000)] });

    // Scenario 3: village grouping and aggregation
    const groups = await deliverableByVillage(store, [savda]);
    expect(groups).toHaveLength(1);
    expect(groups[0].orders.map((o) => o.shop_name)).toEqual(['Shop A', 'Shop B']);
    const vehicleId = await createVehicle(store, 'Tempo 1', 'MH19 AB 1234');
    const { tripId } = await createTrip(store, { tripDate: '2026-12-10', vehicleLocationId: vehicleId, areaIds: [savda], orderIds: groups[0].orders.map((o) => o.id) });
    const sheet = await loadingSheet(store, tripId);
    expect(Object.fromEntries(sheet.rows.map((r) => [r.product_name, [r.required, r.inStore]]))).toEqual({
      Almonds: [2000, 0],
      'Garam Masala': [12000, 20000],
      'Turmeric Powder': [10000, 8000],
    });
    // Orders on a PLANNED trip still reserve store stock
    expect((await stockOf(store, v.garam)).reserved).toBe(12000 + 1000);

    // Scenario 4: loading with shortages
    const loaded = { [v.garam]: { qty: 12000 }, [v.haldi]: { qty: 8000 }, [v.badam]: { qty: 0, unavailable: true } };
    await expect(confirmLoading(store, tripId, loaded)).rejects.toThrow(/short/);
    const { shortages } = await confirmLoading(store, tripId, loaded, true);
    expect(shortages.map((s) => s.shortage)).toEqual([2000, 2000]);
    expect((await stockOf(store, v.garam)).on_hand).toBe(8000);
    expect((await stockOf(store, v.garam)).reserved).toBe(1000); // only Parangaon's order now
    expect((await vehicleStock(store, tripId)).map((r) => [r.product_name, r.qty])).toEqual([
      ['Garam Masala', 12000],
      ['Turmeric Powder', 8000],
    ]);

    // Scenario 5: partial delivery to Shop A with a rate change and a payment
    const billA = (await store.db.get<{ id: string }>('SELECT id FROM delivery_bills WHERE order_id = ?', [oA.orderId]))!.id;
    const bill = await getBill(store, billA);
    const item = (name: string) => bill!.lines.find((l) => l.product_name === name)!.order_item_id;
    const res = await finalizeDelivery(store, billA, {
      lines: [
        { orderItemId: item('Garam Masala'), deliveredQtyBase: 5000, finalRatePaise: 17500, rateChangeReason: 'Agreed with shop' },
        { orderItemId: item('Turmeric Powder'), deliveredQtyBase: 8000, remainderAction: 'BACKORDER' },
        { orderItemId: item('Almonds'), deliveredQtyBase: 0, outcome: 'NOT_AVAILABLE', remainderAction: 'CANCEL' },
      ],
      payment: { amountPaise: 100000, mode: 'CASH' },
    });
    // 5 kg × 175 + 8 kg × 150 = 875 + 1200 = ₹2,075
    expect(res.summary.totalPaise).toBe(207500);
    expect(res.summary.billStatus).toBe('PARTIAL');
    expect(res.backorderId).toBeTruthy();
    const original = await getOrder(store, oA.orderId);
    expect(original!.order.status).toBe('PARTIALLY_DELIVERED');
    expect(original!.lines.find((l) => l.product_name === 'Turmeric Powder')!.qty_base).toBe(10000); // original kept
    const back = await getOrder(store, res.backorderId!);
    expect(back!.lines.map((l) => [l.product_name, l.qty_base])).toEqual([['Turmeric Powder', 2000]]);
    expect(back!.order.status).toBe('CONFIRMED');
    // ledger: 2000 opening + 2075 bill − 1000 paid
    expect(await partyBalancePaise(store, 'RETAILER', shopA)).toBe(200000 + 207500 - 100000);
    expect((await partyLedger(store, 'RETAILER', shopA)).map((r) => r.balance)).toEqual([200000, 407500, 307500]);
    await expect(finalizeDelivery(store, billA, { lines: [] })).rejects.toThrow(/finalized/);

    // Shop B gets everything
    const billB = (await store.db.get<{ id: string }>('SELECT id FROM delivery_bills WHERE order_id = ?', [oB.orderId]))!.id;
    await finalizeDelivery(store, billB, { lines: [] });
    expect((await getOrder(store, oB.orderId))!.order.status).toBe('DELIVERED');

    // Vehicle: 12 − 5 − 7 = 0 garam; 8 − 8 = 0 haldi
    expect(await vehicleStock(store, tripId)).toEqual([]);
    const sum = await tripSummary(store, tripId);
    expect([sum.assigned, sum.delivered, sum.partial, sum.collectedPaise]).toEqual([2, 1, 1, 100000]);
    await closeTrip(store, tripId);
    expect((await store.getRow<{ status: string }>('delivery_trips', tripId))!.status).toBe('CLOSED');

    // Stock never double-deducted: 20 kg − 12 loaded = 8 in store
    expect((await stockOf(store, v.garam)).on_hand).toBe(8000);
    const vehicleTotal = await store.db.get<{ q: number }>('SELECT COALESCE(SUM(qty_delta_base),0) AS q FROM stock_movements WHERE location_id = ?', [vehicleId]);
    expect(vehicleTotal!.q).toBe(0);
    expect(storeLocId).toBeTruthy();

    const dash = await getDashboard(store, '2000-01-01T00:00:00Z');
    expect(dash.wholesaleDeliveredTodayPaise).toBe(207500 + 126000);
    expect(dash.cashCollectedTodayPaise).toBe(100000);
  });

  it('closing a trip returns leftover stock and re-queues undelivered orders', async () => {
    const { store } = await setup();
    const v = await seedCatalog(store);
    const savda = await createArea(store, { name: 'Savda', level: 'VILLAGE' });
    const shop = await createRetailer(store, { shopName: 'Shop A', areaId: savda });
    const o = await createOrder(store, { retailerId: shop, lines: [{ variantId: v.garam, qtyBase: 3000, ratePaise: 18000, rateUnit: 'kg' }] });
    const vehicleId = await createVehicle(store, 'Tempo 1');
    const { tripId } = await createTrip(store, { tripDate: '2026-12-10', vehicleLocationId: vehicleId, areaIds: [savda], orderIds: [o.orderId] });
    await confirmLoading(store, tripId, { [v.garam]: { qty: 3000 } });
    await closeTrip(store, tripId);
    expect((await stockOf(store, v.garam)).on_hand).toBe(20000);
    const order = await getOrder(store, o.orderId);
    expect(order!.order.status).toBe('READY_FOR_DELIVERY');
    expect(order!.order.trip_id).toBeNull();
  });

  it('delivery staff cannot change rates without permission', async () => {
    const owner = await setup();
    const v = await seedCatalog(owner.store);
    const shop = await createRetailer(owner.store, { shopName: 'Shop A' });
    const o = await createOrder(owner.store, { retailerId: shop, lines: [{ variantId: v.garam, qtyBase: 1000, ratePaise: 18000, rateUnit: 'kg' }] });
    const vehicleId = await createVehicle(owner.store, 'Tempo 1');
    const { tripId } = await createTrip(owner.store, { tripDate: '2026-12-10', vehicleLocationId: vehicleId, areaIds: [], orderIds: [o.orderId] });
    await confirmLoading(owner.store, tripId, { [v.garam]: { qty: 1000 } });
    const driver = new LocalStore(owner.db, { ...owner.store.session, permissions: new Set(SYSTEM_ROLES.DELIVERY.permissions) });
    const billId = (await owner.db.get<{ id: string }>('SELECT id FROM delivery_bills'))!.id;
    const itemId = (await getBill(driver, billId))!.lines[0].order_item_id;
    await expect(
      finalizeDelivery(driver, billId, { lines: [{ orderItemId: itemId, deliveredQtyBase: 1000, finalRatePaise: 15000, rateChangeReason: 'x' }] }),
    ).rejects.toThrow(/permission/);
    // Nothing was half-written: the transaction rolled back
    expect((await owner.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM delivery_items'))!.n).toBe(0);
    await finalizeDelivery(driver, billId, { lines: [], payment: { amountPaise: 18000, mode: 'UPI', referenceNo: 'UPI123' } });
    expect(await partyBalancePaise(owner.store, 'RETAILER', shop)).toBe(0);
  });
});
