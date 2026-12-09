/**
 * PRD §26 acceptance scenarios, end to end:
 * a real Fastify server on real Postgres (PGlite) + several simulated phones, each with its own
 * SQLite database, outbox and sync client, talking over the HTTP API.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { uuidv7 } from '@mm/core';
import {
  LocalStore,
  OfflineError,
  SyncClient,
  createOrder,
  createProduct,
  createRetailer,
  createSupplier,
  createTrip,
  createVehicle,
  getOrder,
  listOrders,
  listStock,
  migrate as migrateLocal,
  recordRetailSale,
  transitionOrder,
  updateRetailer,
  type SyncTransport,
} from '@mm/client-data';
import { openNodeDb } from '@mm/client-data/src/node';
import { buildApp, decryptBackup, migrate, openPglite } from '../src';
import { hashSecret } from '../src/auth';

const JWT = 'test-secret';
const BACKUP_KEY = 'test-backup-key';

const ADMIN_PASSWORD = 'admin-test-password';
let app: FastifyInstance;
let adminToken: string;

beforeAll(async () => {
  const db = await openPglite();
  await migrate(db);
  app = buildApp({ db, jwtSecret: JWT, backupKey: BACKUP_KEY, admin: { username: 'admin', passwordHash: await hashSecret(ADMIN_PASSWORD) } });
  await app.ready();
  const r = await call('POST', '/admin/api/login', { username: 'admin', password: ADMIN_PASSWORD });
  adminToken = r.json.token;
});

interface LoginResult {
  accessToken: string;
  refreshToken: string;
  session: { businessId: string; businessCode: string; userId: string; deviceId: string; deviceCode: string; permissions: string[]; userName: string; roleCode: string };
}

async function call<T = any>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, body?: unknown, token?: string): Promise<{ status: number; json: T }> {
  const res = await app.inject({ method, url, payload: body as any, headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { status: res.statusCode, json: res.json() as T };
}

/** A simulated phone: its own SQLite DB, local store, sync client, and an on/off network switch. */
async function phone(login: LoginResult) {
  const db = openNodeDb();
  await migrateLocal(db);
  const s = login.session;
  const store = new LocalStore(db, {
    businessId: s.businessId,
    userId: s.userId,
    deviceId: s.deviceId,
    deviceCode: s.deviceCode,
    permissions: new Set(s.permissions),
  });
  const net = { online: true };
  const transport: SyncTransport = {
    async push(req) {
      if (!net.online) throw new OfflineError('No internet');
      const r = await call('POST', '/sync/push', req, login.accessToken);
      if (r.status !== 200) throw new Error(`push ${r.status}: ${JSON.stringify(r.json)}`);
      return r.json;
    },
    async pull(since, limit) {
      if (!net.online) throw new OfflineError('No internet');
      const r = await call('GET', `/sync/pull?since=${since}&limit=${limit}`, undefined, login.accessToken);
      if (r.status !== 200) throw new Error(`pull ${r.status}: ${JSON.stringify(r.json)}`);
      return r.json;
    },
  };
  const sync = new SyncClient(db, transport, { deviceId: s.deviceId });
  return { db, store, sync, net, login };
}

/** Only the platform admin creates businesses; the owner then logs in with the password they were given. */
async function registerBusiness(name: string, phoneNo: string, extra: Record<string, unknown> = {}) {
  const created = await call('POST', '/admin/api/businesses', { businessName: name, category: 'SPICES', ownerName: 'Owner ' + name, ownerPhone: phoneNo, ownerPassword: 'secret123', ...extra }, adminToken);
  expect(created.status, JSON.stringify(created.json)).toBe(200);
  const r = await call<LoginResult>('POST', '/auth/login', { phone: phoneNo, password: 'secret123' });
  expect(r.status).toBe(200);
  return r.json;
}

async function addStaff(owner: LoginResult, name: string, phoneNo: string, roleCode: string, pin = '1234') {
  const r = await call('POST', '/team/members', { name, phone: phoneNo, roleCode, pin }, owner.accessToken);
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  const login = await call<LoginResult>('POST', '/auth/login', { businessCode: owner.session.businessCode, phone: phoneNo, pin });
  expect(login.status).toBe(200);
  return { login: login.json, memberId: r.json.memberId as string };
}

const stock = async (store: LocalStore, variantId: string) => (await listStock(store, { variantIds: [variantId] }))[0];

describe('PRD acceptance scenarios', () => {
  let ownerLogin: LoginResult;
  let owner: Awaited<ReturnType<typeof phone>>;
  let garam: string;
  let shopA: string;

  beforeAll(async () => {
    ownerLogin = await registerBusiness('Mauli Masale', '9800000001');
    owner = await phone(ownerLogin);
    const first = await owner.sync.sync();
    expect(first.phase).toBe('idle');
    const p = await createProduct(owner.store, {
      name: 'Garam Masala',
      source: 'IN_HOUSE',
      baseUnit: 'g',
      variants: [{ name: 'Loose', priceUnit: 'kg', wholesalePricePaise: 18000, retailPricePaise: 40000, openingStockBase: 20000 }],
    });
    garam = p.variantIds[0];
    shopA = await createRetailer(owner.store, { shopName: 'Shop A', address: 'Station Road' });
    await createSupplier(owner.store, { name: 'Raw Spice Traders' });
    const s = await owner.sync.sync();
    expect(s.phase).toBe('idle');
    expect(s.pending).toBe(0);
  });

  it('registration creates business code, roles, store and a device code', () => {
    expect(ownerLogin.session.businessCode).toMatch(/^MAULI\d{2}$/);
    expect(ownerLogin.session.deviceCode).toBe('D1');
    expect(ownerLogin.session.roleCode).toBe('OWNER');
  });

  it('Scenarios 1 + 2: rep collects orders offline; they sync automatically and the owner sees them', async () => {
    const { login } = await addStaff(ownerLogin, 'Ramesh', '9800000002', 'SALES_REP');
    const rep = await phone(login);
    await rep.sync.sync(); // first-time setup needs internet
    expect((await stock(rep.store, garam)).product_name).toBe('Garam Masala');
    // Sales reps do not receive supplier data (not permitted to read it)
    expect((await rep.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM suppliers'))!.n).toBe(0);

    rep.net.online = false;
    const o1 = await createOrder(rep.store, { retailerId: shopA, lines: [{ variantId: garam, qtyBase: 5000, ratePaise: 18000, rateUnit: 'kg' }] });
    const o2 = await createOrder(rep.store, { retailerId: shopA, lines: [{ variantId: garam, qtyBase: 2000, ratePaise: 18000, rateUnit: 'kg' }] });
    const offline = await rep.sync.sync();
    expect(offline.phase).toBe('offline');
    expect(offline.pending).toBeGreaterThan(0);
    expect(o1.number).toBe('ORD-D2-00001');

    rep.net.online = true;
    const back = await rep.sync.sync();
    expect(back.phase).toBe('idle');
    expect(back.pending).toBe(0);

    await owner.sync.sync();
    const seen = await listOrders(owner.store);
    expect(seen.map((o) => o.number).sort()).toEqual([o1.number, o2.number].sort());
    expect((await getOrder(owner.store, o1.orderId))!.order.rep_name).toBe('Ramesh');
    // Confirmed orders reserve stock on every device after sync
    expect((await stock(owner.store, garam)).reserved).toBe(7000);
  });

  it('Scenario 8: two employees sell offline; both sales survive and replays never duplicate', async () => {
    const { login } = await addStaff(ownerLogin, 'Sunita', '9800000003', 'MANAGER');
    const manager = await phone(login);
    await manager.sync.sync();
    await owner.sync.sync();
    const before = (await stock(owner.store, garam)).on_hand;

    owner.net.online = false;
    manager.net.online = false;
    await recordRetailSale(owner.store, { lines: [{ variantId: garam, qtyBase: 2000 }] });
    await recordRetailSale(manager.store, { lines: [{ variantId: garam, qtyBase: 3000 }] });
    owner.net.online = true;
    manager.net.online = true;

    // Capture the manager's raw ops so we can replay them after they are acknowledged.
    const raw = await manager.db.all<{ op_id: string; entity: string; entity_id: string; kind: string; payload: string; base_version: number; created_at: string }>(
      `SELECT op_id, entity, entity_id, kind, payload, base_version, created_at FROM sync_ops WHERE status = 'pending' ORDER BY seq`,
    );
    await owner.sync.sync();
    await manager.sync.sync();
    await owner.sync.sync();
    expect((await stock(owner.store, garam)).on_hand).toBe(before - 5000);
    expect((await stock(manager.store, garam)).on_hand).toBe(before - 5000);

    // Network glitch: the same batch is delivered again. Nothing is applied twice.
    const replay = await call(
      'POST',
      '/sync/push',
      { deviceId: login.session.deviceId, ops: raw.map((o) => ({ opId: o.op_id, entity: o.entity, entityId: o.entity_id, kind: o.kind, payload: JSON.parse(o.payload), baseVersion: o.base_version, createdAt: o.created_at })) },
      login.accessToken,
    );
    expect(replay.status).toBe(200);
    expect(replay.json.results.every((r: { status: string }) => r.status === 'acked')).toBe(true);
    await owner.sync.sync();
    expect((await stock(owner.store, garam)).on_hand).toBe(before - 5000);
  });

  it('conflicting offline edits to the same retailer are flagged for review, not silently overwritten', async () => {
    const { login } = await addStaff(ownerLogin, 'Vijay', '9800000004', 'MANAGER');
    const other = await phone(login);
    await other.sync.sync();
    await owner.sync.sync();

    owner.net.online = false;
    other.net.online = false;
    await updateRetailer(owner.store, shopA, { address: 'Main Road, Savda' });
    await updateRetailer(other.store, shopA, { address: 'Near Bus Stand', phone: '9822000000' });
    owner.net.online = true;
    other.net.online = true;

    await owner.sync.sync(); // first to reach the server wins the field
    const s = await other.sync.sync();
    expect(s.conflicts).toBeGreaterThan(0);
    // The non-conflicting field (phone) is merged; the conflicting one keeps the server value.
    const row = await other.store.getRow<{ address: string; phone: string }>('retailers', shopA);
    expect(row).toMatchObject({ address: 'Main Road, Savda', phone: '9822000000' });

    const conflicts = await call<any[]>('GET', '/conflicts', undefined, ownerLogin.accessToken);
    expect(conflicts.json).toHaveLength(1);
    expect(conflicts.json[0]).toMatchObject({ field: 'address', server_value: 'Main Road, Savda', client_value: 'Near Bus Stand', client_user_name: 'Vijay' });
    // Owner decides the other device was right.
    const res = await call('POST', `/conflicts/${conflicts.json[0].id}/resolve`, { keep: 'client' }, ownerLogin.accessToken);
    expect(res.status).toBe(200);
    await owner.sync.sync();
    expect((await owner.store.getRow<{ address: string }>('retailers', shopA))!.address).toBe('Near Bus Stand');
    expect((await call<any[]>('GET', '/conflicts', undefined, ownerLogin.accessToken)).json).toHaveLength(0);
  });

  it('status changes that race are rejected and the device is corrected', async () => {
    const { login } = await addStaff(ownerLogin, 'Anil', '9800000005', 'MANAGER');
    const other = await phone(login);
    await owner.sync.sync();
    const { orderId } = await createOrder(owner.store, { retailerId: shopA, lines: [{ variantId: garam, qtyBase: 1000, ratePaise: 18000, rateUnit: 'kg' }] });
    await owner.sync.sync();
    await other.sync.sync();

    await transitionOrder(owner.store, orderId, 'CANCELLED', 'Shop closed');
    await transitionOrder(other.store, orderId, 'PENDING_PREPARATION');
    await owner.sync.sync();
    const s = await other.sync.sync();
    expect(s.rejected).toBe(1);
    const problems = await other.sync.problems();
    expect(problems[0].last_error).toMatch(/already changed/);
    expect((await other.store.getRow<{ status: string }>('sales_orders', orderId))!.status).toBe('CANCELLED');
  });

  it('the server enforces permissions even if a device is tampered with', async () => {
    const { login } = await addStaff(ownerLogin, 'Kiran', '9800000006', 'SALES_REP');
    const storeLoc = (await owner.db.get<{ id: string }>(`SELECT id FROM stock_locations WHERE type = 'STORE'`))!.id;
    const forged = await call(
      'POST',
      '/sync/push',
      {
        deviceId: login.session.deviceId,
        ops: [
          {
            opId: uuidv7(),
            entity: 'stock_movements',
            entityId: uuidv7(),
            kind: 'insert',
            payload: { variant_id: garam, location_id: storeLoc, qty_delta_base: 100000, type: 'ADJUSTMENT', note: 'free stock', occurred_at: new Date().toISOString() },
            baseVersion: 0,
            createdAt: new Date().toISOString(),
          },
          { opId: uuidv7(), entity: 'roles', entityId: uuidv7(), kind: 'upsert', payload: { name: 'Hacker', permissions: ['team.manage'] }, baseVersion: 0, createdAt: new Date().toISOString() },
        ],
      },
      login.accessToken,
    );
    expect(forged.json.results.map((r: { status: string }) => r.status)).toEqual(['rejected', 'rejected']);
    expect(forged.json.results[0].error).toMatch(/permission/);
  });

  it('Scenario 9: reinstalling the app restores everything from the server', async () => {
    const login = await call<LoginResult>('POST', '/auth/login', { businessCode: ownerLogin.session.businessCode, phone: '9800000002', pin: '1234' });
    const fresh = await phone(login.json);
    await fresh.sync.sync();
    const mine = await listOrders(fresh.store, { mine: true });
    expect(mine.length).toBe(2);
    expect((await stock(fresh.store, garam)).on_hand).toBe((await stock(owner.store, garam)).on_hand);
    expect(login.json.session.deviceCode).not.toBe('D2'); // new device, new document number series
  });

  it('Scenario 10: two businesses never see or change each other’s data', async () => {
    const otherBiz = await registerBusiness('Sai Traders', '9900000001');
    const b = await phone(otherBiz);
    await b.sync.sync();
    expect((await b.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM products'))!.n).toBe(0);
    expect((await b.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM retailers'))!.n).toBe(0);
    expect((await b.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM businesses'))!.n).toBe(1);

    // Business B tries to overwrite Business A's retailer by guessing its id.
    const attack = await call(
      'POST',
      '/sync/push',
      {
        deviceId: otherBiz.session.deviceId,
        ops: [{ opId: uuidv7(), entity: 'retailers', entityId: shopA, kind: 'upsert', payload: { shop_name: 'Hacked' }, baseVersion: 9, createdAt: new Date().toISOString() }],
      },
      otherBiz.accessToken,
    );
    expect(attack.json.results[0]).toMatchObject({ status: 'rejected', error: 'Record not found', row: null });
    await owner.sync.sync();
    expect((await owner.store.getRow<{ shop_name: string }>('retailers', shopA))!.shop_name).toBe('Shop A');
    // A's staff phone number cannot log in to B with A's PIN
    const cross = await call('POST', '/auth/login', { businessCode: otherBiz.session.businessCode, phone: '9800000002', pin: '1234' });
    expect(cross.status).toBe(401);
  });

  it('deactivated employees are locked out; refresh tokens rotate and reuse is detected', async () => {
    const { login, memberId } = await addStaff(ownerLogin, 'Temp', '9800000007', 'DELIVERY');
    const refreshed = await call<LoginResult>('POST', '/auth/refresh', { refreshToken: login.refreshToken });
    expect(refreshed.status).toBe(200);
    const reuse = await call('POST', '/auth/refresh', { refreshToken: login.refreshToken });
    expect(reuse.status).toBe(401);
    const afterReuse = await call('POST', '/auth/refresh', { refreshToken: refreshed.json.refreshToken });
    expect(afterReuse.status).toBe(401); // whole device session revoked after token reuse

    const fresh = (await call<LoginResult>('POST', '/auth/login', { businessCode: ownerLogin.session.businessCode, phone: '9800000007', pin: '1234' })).json;
    expect((await call('PATCH', `/team/members/${memberId}`, { status: 'DEACTIVATED' }, ownerLogin.accessToken)).status).toBe(200);
    expect((await call('GET', '/sync/pull?since=0', undefined, fresh.accessToken)).status).toBe(403);
    expect((await call('POST', '/auth/refresh', { refreshToken: fresh.refreshToken })).status).toBe(401);
    // Staff cannot manage the team
    const rep = (await call<LoginResult>('POST', '/auth/login', { businessCode: ownerLogin.session.businessCode, phone: '9800000002', pin: '1234' })).json;
    expect((await call('POST', '/team/members', { name: 'X', phone: '1', roleCode: 'OWNER', pin: '1111' }, rep.accessToken)).status).toBe(403);
  });

  it('backups are encrypted per tenant and restorable', async () => {
    const r = await call('POST', '/backup/export', {}, ownerLogin.accessToken);
    expect(r.status).toBe(200);
    const blob = Buffer.from(r.json.data, 'base64');
    expect(blob.toString('utf8')).not.toContain('Garam Masala');
    const restored = decryptBackup(BACKUP_KEY, ownerLogin.session.businessId, blob) as { tables: Record<string, { name?: string }[]> };
    expect(restored.tables.products.map((p) => p.name)).toContain('Garam Masala');
    expect(restored.tables.stock_movements.length).toBe(r.json.counts.stock_movements);
    expect(() => decryptBackup(BACKUP_KEY, uuidv7(), blob)).toThrow();
  });
});

describe('Platform admin (provider)', () => {
  it('there is no public sign-up; only the admin can create businesses', async () => {
    expect((await call('POST', '/auth/register', { businessName: 'Free', ownerName: 'x', phone: '1', password: 'secret123' })).status).toBe(404);
    expect((await call('POST', '/admin/api/businesses', { businessName: 'Free' })).status).toBe(401);
    const owner = await registerBusiness('Owner Probe', '9500000001');
    // A business owner's token is not an admin token.
    expect((await call('GET', '/admin/api/businesses', undefined, owner.accessToken)).status).toBe(401);
  });

  it('rejects a wrong admin password and rate-limits guessing', async () => {
    for (let i = 0; i < 8; i++) expect((await call('POST', '/admin/api/login', { username: 'admin', password: 'nope' + i })).status).toBe(401);
    expect((await call('POST', '/admin/api/login', { username: 'admin', password: ADMIN_PASSWORD })).status).toBe(429);
  });

  it('serves the admin website', async () => {
    const res = await app.inject({ method: 'GET', url: '/admin' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.body).toContain('Admin login');
  });

  it('lists clients with employee counts; locking blocks login, sync and refresh; unlocking restores', async () => {
    const owner = await registerBusiness('Lock Test Traders', '9500000002');
    await addStaff(owner, 'Rep One', '9500000003', 'SALES_REP');
    const list = await call<any[]>('GET', '/admin/api/businesses', undefined, adminToken);
    const row = list.json.find((b) => b.business_code === owner.session.businessCode)!;
    expect(row).toMatchObject({ users_total: 2, users_active: 2, status: 'ACTIVE', owner_phone: '9500000002' });

    expect((await call('PATCH', `/admin/api/businesses/${row.id}`, { status: 'LOCKED', lockReason: 'Payment pending' }, adminToken)).status).toBe(200);
    const pull = await call('GET', '/sync/pull?since=0', undefined, owner.accessToken);
    expect(pull.status).toBe(423);
    expect(pull.json.error).toMatch(/Payment pending/);
    expect((await call('POST', '/auth/login', { phone: '9500000002', password: 'secret123' })).status).toBe(423);
    expect((await call('POST', '/auth/login', { businessCode: owner.session.businessCode, phone: '9500000003', pin: '1234' })).status).toBe(423);
    expect((await call('POST', '/auth/refresh', { refreshToken: owner.refreshToken })).status).toBe(423);

    expect((await call('PATCH', `/admin/api/businesses/${row.id}`, { status: 'ACTIVE' }, adminToken)).status).toBe(200);
    expect((await call('GET', '/sync/pull?since=0', undefined, owner.accessToken)).status).toBe(200);
    expect((await call('POST', '/auth/login', { phone: '9500000002', password: 'secret123' })).status).toBe(200);
  });

  it('enforces the employee limit set by the provider', async () => {
    const owner = await registerBusiness('Seat Test Stores', '9500000010', { maxUsers: 2 });
    await addStaff(owner, 'First', '9500000011', 'SALES_REP');
    const third = await call('POST', '/team/members', { name: 'Friend', phone: '9500000012', roleCode: 'SALES_REP', pin: '1234' }, owner.accessToken);
    expect(third.status).toBe(403);
    expect(third.json.error).toMatch(/User limit/);
  });

  it('exports and permanently deletes a client (with code confirmation); other clients are untouched', async () => {
    const owner = await registerBusiness('Delete Me Masala', '9500000020');
    const p = await phone(owner);
    await p.sync.sync();
    await createProduct(p.store, { name: 'Haldi', source: 'IN_HOUSE', baseUnit: 'g', variants: [{ name: 'Loose', priceUnit: 'kg', openingStockBase: 5000 }] });
    await createRetailer(p.store, { shopName: 'Gone Shop', openingBalancePaise: 1000 });
    await p.sync.sync();
    const id = owner.session.businessId;
    const exp = await call('GET', `/admin/api/businesses/${id}/export`, undefined, adminToken);
    expect(exp.json.tables.products).toHaveLength(1);
    expect(exp.json.tables.stock_movements).toHaveLength(1);

    expect((await call('DELETE', `/admin/api/businesses/${id}`, { confirmCode: 'WRONG' }, adminToken)).status).toBe(400);
    const del = await app.inject({ method: 'DELETE', url: `/admin/api/businesses/${id}`, payload: { confirmCode: owner.session.businessCode }, headers: { authorization: `Bearer ${adminToken}` } });
    expect(del.statusCode, del.body).toBe(200);
    expect(del.json().rows).toBeGreaterThan(5);
    expect((await call('POST', '/auth/login', { phone: '9500000020', password: 'secret123' })).status).toBe(401);
    expect((await call<any[]>('GET', '/admin/api/businesses', undefined, adminToken)).json.some((b) => b.id === id)).toBe(false);
  });
});

describe('CSV onboarding import (admin)', () => {
  it('imports products with opening stock and retailers with balances; a phone sees them after sync', async () => {
    const owner = await registerBusiness('Import Masale', '9500000030');
    const id = owner.session.businessId;
    const products = [
      'name,name_mr,category,source,unit,variant,retail_price,wholesale_price,purchase_price,min_stock,opening_stock,barcode,sku',
      'Garam Masala,गरम मसाला,Masala,IN_HOUSE,kg,Loose,400,180,120,5,20,,GM-L',
      'Garam Masala,गरम मसाला,Masala,IN_HOUSE,pcs,100 g packet,45,38,25,20,100,8901234567890,GM-100',
      '"Cashew, W240",काजू,Dry fruits,EXTERNAL,kg,Loose,"1,050",950,850,2,7.5,,',
    ].join('\n');
    const r1 = await call('POST', `/admin/api/businesses/${id}/import`, { kind: 'products', csv: products }, adminToken);
    expect(r1.status, JSON.stringify(r1.json)).toBe(200);
    expect(r1.json).toEqual({ created: 2, rows: 3 });
    const r2 = await call('POST', `/admin/api/businesses/${id}/import`, { kind: 'retailers', csv: 'shop_name,owner_name,phone,village,address,opening_balance\nShree Kirana,Ramesh,98,Savda,,2000\nSai Stores,,,Savda,,' }, adminToken);
    expect(r2.json).toEqual({ created: 2, rows: 2 });

    const p = await phone(owner);
    await p.sync.sync();
    const all = await listStock(p.store);
    const byName = Object.fromEntries(all.map((s) => [`${s.product_name}|${s.variant_name}`, s]));
    expect(byName['Garam Masala|Loose']).toMatchObject({ on_hand: 20000, retail_price_paise: 40000, wholesale_price_paise: 18000, min_stock_base: 5000 });
    expect(byName['Garam Masala|100 g packet']).toMatchObject({ on_hand: 100, base_unit: 'pcs' });
    expect(byName['Cashew, W240|Loose']).toMatchObject({ on_hand: 7500, retail_price_paise: 105000 });
    expect((await listStock(p.store, { search: '8901234567890' }))[0].variant_name).toBe('100 g packet');
    const villages = await p.db.all<{ name: string }>('SELECT name FROM areas');
    expect(villages.map((v) => v.name)).toEqual(['Savda']);
    const bal = await p.db.get<{ b: number }>(`SELECT SUM(debit_paise - credit_paise) AS b FROM ledger_entries`);
    expect(bal!.b).toBe(200000);
  });

  it('rejects the whole file if any row is bad, listing the rows', async () => {
    const owner = await registerBusiness('Bad Import Co', '9500000031');
    const r = await call(
      'POST',
      `/admin/api/businesses/${owner.session.businessId}/import`,
      { kind: 'products', csv: 'name,unit,retail_price\nGood,kg,100\n,kg,5\nOdd,bucket,1\nPricey,kg,abc' },
      adminToken,
    );
    expect(r.status).toBe(400);
    expect(r.json.error).toMatch(/Row 3: name is missing/);
    expect(r.json.error).toMatch(/Row 4: unknown unit/);
    expect(r.json.error).toMatch(/Row 5: retail_price/);
    const p = await phone(owner);
    await p.sync.sync();
    expect(await listStock(p.store)).toEqual([]);
  });
});

describe('Role-scoped sync (PRD §3)', () => {
  it('drivers receive only their own trips; reps receive only their own orders', async () => {
    const ownerLogin = await registerBusiness('Scope Test Masale', '9500000040');
    const owner = await phone(ownerLogin);
    await owner.sync.sync();
    const { login: repLogin } = await addStaff(ownerLogin, 'Rep A', '9500000041', 'SALES_REP');
    const { login: rep2Login } = await addStaff(ownerLogin, 'Rep B', '9500000042', 'SALES_REP');
    const { login: d1Login } = await addStaff(ownerLogin, 'Driver 1', '9500000043', 'DELIVERY');
    const { login: d2Login } = await addStaff(ownerLogin, 'Driver 2', '9500000044', 'DELIVERY');
    const v = (await createProduct(owner.store, { name: 'Haldi', source: 'IN_HOUSE', baseUnit: 'g', variants: [{ name: 'Loose', priceUnit: 'kg', openingStockBase: 50000 }] })).variantIds[0];
    const shop = await createRetailer(owner.store, { shopName: 'Shop' });
    const vehicle = await createVehicle(owner.store, 'Tempo');
    await owner.sync.sync();

    const repA = await phone(repLogin);
    const repB = await phone(rep2Login);
    await repA.sync.sync();
    await repB.sync.sync();
    const line = [{ variantId: v, qtyBase: 1000, ratePaise: 15000, rateUnit: 'kg' }];
    const oA = await createOrder(repA.store, { retailerId: shop, lines: line });
    const oB = await createOrder(repB.store, { retailerId: shop, lines: line });
    await repA.sync.sync();
    await repB.sync.sync();
    await owner.sync.sync();
    await repA.sync.sync();
    expect((await repA.db.all<{ id: string }>('SELECT id FROM sales_orders')).map((r) => r.id)).toEqual([oA.orderId]);

    await createTrip(owner.store, { tripDate: '2026-12-10', vehicleLocationId: vehicle, driverUserId: d1Login.session.userId, areaIds: [], orderIds: [oA.orderId] });
    await createTrip(owner.store, { tripDate: '2026-12-10', vehicleLocationId: vehicle, driverUserId: d2Login.session.userId, areaIds: [], orderIds: [oB.orderId] });
    await owner.sync.sync();

    const d1 = await phone(d1Login);
    await d1.sync.sync();
    expect((await d1.db.all<{ driver_user_id: string }>('SELECT driver_user_id FROM delivery_trips')).map((r) => r.driver_user_id)).toEqual([d1Login.session.userId]);
    expect((await d1.db.all<{ order_id: string }>('SELECT order_id FROM delivery_bills')).map((r) => r.order_id)).toEqual([oA.orderId]);
    expect((await d1.db.all<{ id: string }>('SELECT id FROM sales_orders')).map((r) => r.id)).toEqual([oA.orderId]);
    // The owner still sees everything.
    expect((await owner.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM delivery_trips'))!.n).toBe(2);
  });
});

describe('Client branding and owner backup', () => {
  it('admin branding reaches the phone through sync; invalid input is refused', async () => {
    const ownerLogin = await registerBusiness('Brand Masale', '9500000050');
    const id = ownerLogin.session.businessId;
    expect((await call('POST', `/admin/api/businesses/${id}/brand`, { color: 'red' }, adminToken)).status).toBe(400);
    expect((await call('POST', `/admin/api/businesses/${id}/brand`, { logo: 'data:text/html;base64,PHNjcmlwdD4=' }, adminToken)).status).toBe(400);
    const logo = 'data:image/png;base64,iVBORw0KGgo=';
    expect((await call('POST', `/admin/api/businesses/${id}/brand`, { color: '#1D4ED8', logo }, adminToken)).status).toBe(200);
    const p = await phone(ownerLogin);
    await p.sync.sync();
    const row = await p.db.get<{ settings: string }>('SELECT settings FROM businesses');
    expect(JSON.parse(row!.settings).brand).toEqual({ color: '#1D4ED8', logo });
    expect(p.sync.lastChanges).toBeGreaterThan(0);
    await p.sync.sync();
    expect(p.sync.lastChanges).toBe(0); // nothing new → app does not refresh screens
  });

  it('owners can download a full backup; sales reps cannot', async () => {
    const ownerLogin = await registerBusiness('Backup Masale', '9500000060');
    const { login: rep } = await addStaff(ownerLogin, 'Rep', '9500000061', 'SALES_REP');
    const b = await call('GET', '/backup/download', undefined, ownerLogin.accessToken);
    expect(b.status).toBe(200);
    expect(b.json.tables.businesses[0].name).toBe('Backup Masale');
    expect((await call('GET', '/backup/download', undefined, rep.accessToken)).status).toBe(403);
  });
});
