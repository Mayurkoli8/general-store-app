import { describe, expect, it } from 'vitest';
import {
  adjustmentDelta,
  backoffMs,
  canTransition,
  computeBalances,
  computeLoadingSheet,
  detectFieldConflicts,
  docNumber,
  effectivePermissions,
  formatINR,
  formatQty,
  ledgerSides,
  lineTotal,
  loadAll,
  partyBalance,
  reconcileDeliveryLine,
  runningLedger,
  shortages,
  stockLevel,
  summarizeBill,
  SYSTEM_ROLES,
  toBase,
  unitsFor,
  uuidv7,
  validateMovement,
  checkColumns,
  entityDef,
  ENTITIES,
  toWire,
} from '../src';

describe('ids', () => {
  it('uuidv7 is valid, unique and time-ordered', () => {
    const ids = Array.from({ length: 2000 }, () => uuidv7());
    expect(new Set(ids).size).toBe(2000);
    expect(ids[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect([...ids].sort()).toEqual(ids);
  });
  it('doc numbers are device-scoped', () => {
    expect(docNumber('ORD', 'K3', 42)).toBe('ORD-K3-00042');
  });
});

describe('units', () => {
  it('converts kg to grams as integers', () => {
    expect(toBase(1.5, 'kg', 'g')).toBe(1500);
    expect(toBase(0.333, 'kg', 'g')).toBe(333);
    expect(toBase(5, 'l', 'ml')).toBe(5000);
    expect(toBase(2, 'dozen', 'pcs')).toBe(24);
    expect(toBase(3, 'box', 'pcs', { box: 24 })).toBe(72);
  });
  it('refuses cross-dimension conversions', () => {
    expect(() => toBase(1, 'kg', 'ml')).toThrow();
  });
  it('formats in the natural unit', () => {
    expect(formatQty(1500, 'g')).toBe('1.5 kg');
    expect(formatQty(500, 'g')).toBe('500 g');
    expect(formatQty(5000, 'ml')).toBe('5 L');
    expect(formatQty(-250, 'g')).toBe('-250 g');
    expect(formatQty(12, 'pcs')).toBe('12 pcs');
  });
  it('lists entry units largest first', () => {
    expect(unitsFor('g')).toEqual(['kg', 'g']);
    expect(unitsFor('pcs', { box: 24 })).toEqual(['box', 'dozen', 'pcs']);
  });
});

describe('money', () => {
  it('formats with Indian grouping', () => {
    expect(formatINR(450000)).toBe('₹4,500');
    expect(formatINR(12345650)).toBe('₹1,23,456.50');
    expect(formatINR(-20000)).toBe('-₹200');
    expect(formatINR(0)).toBe('₹0');
  });
  it('computes line totals from per-unit rates', () => {
    // 7 kg at ₹180/kg = ₹1,260
    expect(lineTotal(7000, 18000, 'kg', 'g')).toBe(126000);
    // 500 g at ₹180/kg = ₹90
    expect(lineTotal(500, 18000, 'kg', 'g')).toBe(9000);
    // 12 pcs at ₹10/pc
    expect(lineTotal(12, 1000, 'pcs', 'pcs')).toBe(12000);
  });
});

describe('permissions', () => {
  it('owner has everything; sales rep cannot see financial reports', () => {
    const owner = effectivePermissions({ rolePermissions: SYSTEM_ROLES.OWNER.permissions });
    const rep = effectivePermissions({ rolePermissions: SYSTEM_ROLES.SALES_REP.permissions });
    expect(owner.has('reports.financial')).toBe(true);
    expect(rep.has('orders.create')).toBe(true);
    expect(rep.has('reports.financial')).toBe(false);
    expect(rep.has('team.manage')).toBe(false);
    expect(rep.has('stock.adjust')).toBe(false);
  });
  it('supports per-member extra and revoked permissions', () => {
    const p = effectivePermissions({
      rolePermissions: SYSTEM_ROLES.DELIVERY.permissions,
      extraPermissions: ['delivery.rate_change'],
      revokedPermissions: ['payments.collect'],
    });
    expect(p.has('delivery.rate_change')).toBe(true);
    expect(p.has('payments.collect')).toBe(false);
  });
});

describe('state machines', () => {
  it('controls order transitions', () => {
    expect(canTransition('sales_orders', 'DRAFT', 'CONFIRMED')).toBe(true);
    expect(canTransition('sales_orders', 'DRAFT', 'DELIVERED')).toBe(false);
    expect(canTransition('sales_orders', 'DELIVERED', 'CANCELLED')).toBe(false);
    expect(canTransition('sales_orders', 'ASSIGNED_TO_DELIVERY', 'PARTIALLY_DELIVERED')).toBe(true);
    expect(canTransition('sales_orders', 'CONFIRMED', 'CONFIRMED')).toBe(true);
  });
  it('controls trips and bills', () => {
    expect(canTransition('delivery_trips', 'PLANNED', 'IN_PROGRESS')).toBe(false);
    expect(canTransition('delivery_trips', 'PLANNED', 'LOADED')).toBe(true);
    expect(canTransition('delivery_bills', 'DELIVERED', 'PENDING')).toBe(false);
  });
});

describe('inventory', () => {
  it('derives balances from movements; concurrent sales both count', () => {
    const b = computeBalances([
      { variant_id: 'v', location_id: 'store', qty_delta_base: 10000, type: 'PURCHASE_RECEIVED' },
      { variant_id: 'v', location_id: 'store', qty_delta_base: -2000, type: 'RETAIL_SALE' },
      { variant_id: 'v', location_id: 'store', qty_delta_base: -3000, type: 'RETAIL_SALE' },
      { variant_id: 'v', location_id: 'store', qty_delta_base: -4000, type: 'TRANSFER_OUT' },
      { variant_id: 'v', location_id: 'van', qty_delta_base: 4000, type: 'TRANSFER_IN' },
    ]);
    expect(b.get('v|store')).toBe(1000);
    expect(b.get('v|van')).toBe(4000);
  });
  it('validates movement direction', () => {
    expect(() => validateMovement('RETAIL_SALE', 500)).toThrow();
    expect(() => validateMovement('PURCHASE_RECEIVED', -5)).toThrow();
    expect(() => validateMovement('ADJUSTMENT', -5)).not.toThrow();
    expect(() => validateMovement('ADJUSTMENT', 0)).toThrow();
  });
  it('classifies stock levels', () => {
    expect(stockLevel(4000, 5000)).toBe('LOW');
    expect(stockLevel(0, 5000)).toBe('OUT');
    expect(stockLevel(-1, 0)).toBe('NEGATIVE');
    expect(stockLevel(6000, 5000)).toBe('OK');
    expect(adjustmentDelta(45000, 43500)).toBe(-1500);
  });
});

describe('vehicle loading', () => {
  const lines = [
    { variant_id: 'garam', qty_base: 5000 },
    { variant_id: 'haldi', qty_base: 10000 },
    { variant_id: 'garam', qty_base: 7000 },
    { variant_id: 'badam', qty_base: 2000 },
  ];
  it('aggregates required quantities across orders', () => {
    const rows = computeLoadingSheet(lines, { garam: 20000, haldi: 8000, badam: 0 });
    const req = Object.fromEntries(rows.map((r) => [r.variant_id, r.required]));
    expect(req).toEqual({ garam: 12000, haldi: 10000, badam: 2000 });
  });
  it('mark-all-loaded is capped by store stock and reports shortages', () => {
    const rows = computeLoadingSheet(lines, { garam: 20000, haldi: 8000, badam: 0 });
    const loaded = loadAll(rows);
    expect(loaded).toEqual({ garam: { qty: 12000 }, haldi: { qty: 8000 }, badam: { qty: 0, unavailable: true } });
    const after = computeLoadingSheet(lines, { garam: 20000, haldi: 8000, badam: 0 }, loaded);
    expect(shortages(after).map((r) => [r.variant_id, r.shortage])).toEqual([
      ['haldi', 2000],
      ['badam', 2000],
    ]);
  });
});

describe('delivery reconciliation (PRD §12.6, scenario 5)', () => {
  const base = { variantId: 'v', baseUnit: 'g' as const, rateUnit: 'kg', originalRatePaise: 18000 };
  it('10 kg ordered, 7 delivered → bill for 7 kg, 3 kg backordered', () => {
    const r = reconcileDeliveryLine({ ...base, orderItemId: 'a', orderedQtyBase: 10000, deliveredQtyBase: 7000 });
    expect(r.outcome).toBe('PARTIAL');
    expect(r.remainderQtyBase).toBe(3000);
    expect(r.remainderAction).toBe('BACKORDER');
    expect(r.lineTotalPaise).toBe(126000);
  });
  it('rate change needs a reason and recalculates', () => {
    expect(() =>
      reconcileDeliveryLine({ ...base, orderItemId: 'a', orderedQtyBase: 5000, deliveredQtyBase: 5000, finalRatePaise: 17500 }),
    ).toThrow(/reason/);
    const r = reconcileDeliveryLine({
      ...base,
      orderItemId: 'a',
      orderedQtyBase: 5000,
      deliveredQtyBase: 5000,
      finalRatePaise: 17500,
      rateChangeReason: 'Agreed with shop',
    });
    expect(r.rateChanged).toBe(true);
    expect(r.lineTotalPaise).toBe(87500);
  });
  it('cannot deliver more than ordered', () => {
    expect(() => reconcileDeliveryLine({ ...base, orderItemId: 'a', orderedQtyBase: 1000, deliveredQtyBase: 1500 })).toThrow();
  });
  it('summarises the PRD example bill', () => {
    const s = summarizeBill([
      { ...base, orderItemId: 'garam', orderedQtyBase: 5000, deliveredQtyBase: 5000 },
      { ...base, orderItemId: 'haldi', orderedQtyBase: 10000, deliveredQtyBase: 8000 },
      { ...base, orderItemId: 'badam', orderedQtyBase: 2000, deliveredQtyBase: 0, remainderAction: 'CANCEL' },
    ]);
    expect(s.billStatus).toBe('PARTIAL');
    expect(s.orderStatus).toBe('PARTIALLY_DELIVERED');
    expect(s.totalPaise).toBe(90000 + 144000);
    expect(s.backorderLines.map((l) => l.orderItemId)).toEqual(['haldi']);
    expect(s.lines[2].outcome).toBe('NOT_AVAILABLE');
  });
  it('nothing delivered and backordered → order goes back to the queue', () => {
    const s = summarizeBill([{ ...base, orderItemId: 'a', orderedQtyBase: 1000, deliveredQtyBase: 0, outcome: 'REFUSED' }]);
    expect(s.billStatus).toBe('NOT_DELIVERED');
    expect(s.orderStatus).toBe('READY_FOR_DELIVERY');
    expect(s.backorderLines).toEqual([]);
  });
});

describe('ledger (PRD §14.3 example)', () => {
  it('computes the retailer balance and running ledger', () => {
    const entries = [
      ledgerSides('OPENING', 200000),
      ledgerSides('DELIVERY_BILL', 450000),
      ledgerSides('PAYMENT_IN', 300000),
      ledgerSides('DELIVERY_BILL', 280000),
    ];
    expect(partyBalance('RETAILER', entries)).toBe(630000);
    expect(runningLedger('RETAILER', entries).map((r) => r.balance)).toEqual([200000, 650000, 350000, 630000]);
  });
  it('supplier balance: purchases owed minus payments made', () => {
    expect(partyBalance('SUPPLIER', [ledgerSides('PURCHASE', 1000000), ledgerSides('PAYMENT_OUT', 400000)])).toBe(600000);
  });
});

describe('sync conflict detection', () => {
  it('flags only fields another device changed after our base version', () => {
    const stored = { address: 'Station Road', phone: '999' };
    const meta = { address: [3, 'dev-B'] as [number, string], phone: [1, 'dev-A'] as [number, string] };
    expect(detectFieldConflicts(stored, meta, { address: 'Main Road', phone: '888' }, 2, 'dev-A')).toEqual(['address']);
    // same device editing sequentially never conflicts with itself
    expect(detectFieldConflicts(stored, meta, { address: 'Main Road' }, 2, 'dev-B')).toEqual([]);
    // same value is not a conflict
    expect(detectFieldConflicts(stored, meta, { address: 'Station Road' }, 2, 'dev-A')).toEqual([]);
  });
  it('backs off exponentially with a cap', () => {
    expect(backoffMs(0, () => 0.5)).toBe(5000);
    expect(backoffMs(3, () => 0.5)).toBe(40000);
    expect(backoffMs(50, () => 0.5)).toBe(900000);
  });
});

describe('entity registry', () => {
  it('every ref points at a known table', () => {
    const tables = new Set(Object.values(ENTITIES).map((d) => d.table));
    for (const def of Object.values(ENTITIES)) {
      for (const [col, spec] of Object.entries(def.columns)) {
        if ('ref' in spec && spec.ref) expect(tables.has(spec.ref), `${def.table}.${col} → ${spec.ref}`).toBe(true);
      }
    }
  });
  it('validates required columns and enums', () => {
    const def = entityDef('stock_movements');
    expect(checkColumns(def, { variant_id: 'x', location_id: 'y', qty_delta_base: 5, type: 'NOPE', occurred_at: 'now' }, true)).toMatch(/invalid/);
    expect(checkColumns(def, { location_id: 'y', qty_delta_base: 5, type: 'RETAIL_SALE', occurred_at: 'now' }, true)).toMatch(/required/);
  });
  it('keeps JSON string values intact when converting server rows (regression)', () => {
    expect(toWire({ type: 'json' }, 'Main Road, Savda')).toBe('Main Road, Savda');
    expect(toWire({ type: 'int' }, 12n)).toBe(12);
    expect(toWire({ type: 'ts' }, new Date('2026-12-08T00:00:00Z'))).toBe('2026-12-08T00:00:00.000Z');
  });
  it('rate change on delivery requires permission', () => {
    const def = entityDef('delivery_items');
    const row = { final_rate_paise: 17500, original_rate_paise: 18000, delivered_qty_base: 1, ordered_qty_base: 1 };
    expect(def.validate!(row, null, new Set(['delivery.execute']))).toMatch(/permission/);
    expect(def.validate!(row, null, new Set(['delivery.execute', 'delivery.rate_change']))).toBeNull();
  });
});
