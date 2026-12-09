import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import {
  ENTITIES,
  PULL_PAGE_SIZE,
  effectivePermissions,
  type Permission,
  type PushRequest,
  uuidv7,
} from '@mm/core';
import type { Db } from './db/db';
import { hashSecret, newRefreshToken, sha256, signJwt, verifyJwt, verifySecret } from './auth';
import { feed, insertRow, processPull, processPush, updateRow, type AuthContext } from './sync';
import { exportBackup } from './backup';
import { LoginLimiter, registerAdminRoutes, type AdminConfig } from './admin';
import { PlatformError, exportBusiness, normalizePhone } from './platform';

export interface AppOptions {
  db: Db;
  jwtSecret: string;
  backupKey: string;
  /** Platform admin (provider) credentials. Omit to disable the admin site. */
  admin?: AdminConfig;
  logger?: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthContext & { roleCode: string | null; memberId: string };
  }
}

class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

const REFRESH_TTL_DAYS = 90;

export function buildApp(opts: AppOptions): FastifyInstance {
  const { db } = opts;
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 4 * 1024 * 1024 });

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    const status = err instanceof HttpError || err instanceof PlatformError ? err.statusCode : (err.statusCode ?? 500);
    if (status >= 500) app.log.error(err);
    reply.status(status).send({ error: status >= 500 ? 'Server error' : err.message });
  });

  // ───────── helpers ─────────

  const loginLimiter = new LoginLimiter(10);

  /** A business locked by the provider (e.g. unpaid) cannot log in, refresh or sync. HTTP 423. */
  async function assertBusinessActive(businessId: string) {
    const b = (await db.query<{ status: string; lock_reason: string | null }>('SELECT status, lock_reason FROM businesses WHERE id = $1', [businessId]))[0];
    if (!b) throw new HttpError(401, 'Please log in again');
    if (b.status === 'LOCKED') throw new HttpError(423, `Account locked${b.lock_reason ? ': ' + b.lock_reason : ''}. Please contact your app provider.`);
  }

  /** Seat limit set by the provider: active members may not exceed max_users. */
  async function assertSeatAvailable(q: Db, businessId: string) {
    const r = (
      await q.query<{ max_users: number | null; active: number }>(
        `SELECT max_users, (SELECT COUNT(*)::int FROM business_memberships WHERE business_id = $1 AND status = 'ACTIVE') AS active FROM businesses WHERE id = $1`,
        [businessId],
      )
    )[0];
    if (r?.max_users != null && Number(r.active) >= Number(r.max_users)) {
      throw new HttpError(403, `User limit reached (${r.max_users}). Please contact your app provider to add more users.`);
    }
  }

  async function loadMembership(userId: string, businessId: string) {
    const rows = await db.query<{
      id: string;
      status: string;
      role_code: string | null;
      role_permissions: string[];
      extra_permissions: string[] | null;
      revoked_permissions: string[] | null;
      display_name: string;
    }>(
      `SELECT m.id, m.status, r.code AS role_code, r.permissions AS role_permissions, m.extra_permissions, m.revoked_permissions, m.display_name
         FROM business_memberships m JOIN roles r ON r.id = m.role_id
        WHERE m.user_id = $1 AND m.business_id = $2`,
      [userId, businessId],
    );
    return rows[0];
  }

  async function issueSession(userId: string, businessId: string, device: { id: string; code: string }) {
    await assertBusinessActive(businessId);
    const m = await loadMembership(userId, businessId);
    if (!m || m.status !== 'ACTIVE') throw new HttpError(403, 'This account is not active for the business');
    const { token, hash } = newRefreshToken();
    await db.query(
      `INSERT INTO refresh_tokens (id, device_id, user_id, business_id, token_hash, expires_at) VALUES ($1, $2, $3, $4, $5, now() + interval '${REFRESH_TTL_DAYS} days')`,
      [uuidv7(), device.id, userId, businessId, hash],
    );
    const biz = (await db.query<{ name: string; business_code: string }>('SELECT name, business_code FROM businesses WHERE id = $1', [businessId]))[0];
    const perms = effectivePermissions({
      rolePermissions: m.role_permissions ?? [],
      extraPermissions: m.extra_permissions ?? [],
      revokedPermissions: m.revoked_permissions ?? [],
    });
    return {
      accessToken: signJwt({ sub: userId, bid: businessId, did: device.id }, opts.jwtSecret),
      refreshToken: token,
      session: {
        businessId,
        businessName: biz.name,
        businessCode: biz.business_code,
        userId,
        userName: m.display_name,
        memberId: m.id,
        roleCode: m.role_code,
        permissions: [...perms],
        deviceId: device.id,
        deviceCode: device.code,
      },
    };
  }

  async function registerDevice(businessId: string, userId: string, info: { platform?: string; appVersion?: string } = {}) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const n = Number((await db.query<{ n: number | string }>('SELECT COUNT(*) AS n FROM devices WHERE business_id = $1', [businessId]))[0].n);
      const code = `D${n + 1 + attempt}`;
      const id = uuidv7();
      try {
        await db.query('INSERT INTO devices (id, business_id, user_id, device_code, platform, app_version) VALUES ($1, $2, $3, $4, $5, $6)', [
          id,
          businessId,
          userId,
          code,
          info.platform ?? null,
          info.appVersion ?? null,
        ]);
        return { id, code };
      } catch (e) {
        if (!/unique|duplicate/i.test(String(e))) throw e;
      }
    }
    throw new HttpError(500, 'Could not register device');
  }

  async function authenticate(req: FastifyRequest) {
    const h = req.headers.authorization;
    const claims = h?.startsWith('Bearer ') ? verifyJwt(h.slice(7), opts.jwtSecret) : null;
    if (!claims) throw new HttpError(401, 'Please log in again');
    await assertBusinessActive(claims.bid);
    const device = (await db.query<{ revoked_at: string | null }>('SELECT revoked_at FROM devices WHERE id = $1 AND business_id = $2', [claims.did, claims.bid]))[0];
    if (!device || device.revoked_at) throw new HttpError(401, 'This device has been signed out by the owner');
    const m = await loadMembership(claims.sub, claims.bid);
    if (!m || m.status !== 'ACTIVE') throw new HttpError(403, 'Your account has been deactivated');
    req.auth = {
      userId: claims.sub,
      businessId: claims.bid,
      deviceId: claims.did,
      memberId: m.id,
      roleCode: m.role_code,
      permissions: effectivePermissions({
        rolePermissions: m.role_permissions ?? [],
        extraPermissions: m.extra_permissions ?? [],
        revokedPermissions: m.revoked_permissions ?? [],
      }),
    };
  }

  function need(req: FastifyRequest, p: Permission) {
    if (!req.auth?.permissions.has(p)) throw new HttpError(403, 'You do not have permission for this');
  }

  const authed = { preHandler: async (req: FastifyRequest, _rep: FastifyReply) => authenticate(req) };

  async function createMembership(
    q: Db,
    businessId: string,
    userId: string,
    roleId: string,
    displayName: string,
    phone: string,
    pinHash: string | null,
    createdBy: string | null,
  ) {
    const id = uuidv7();
    await insertRow(q, ENTITIES.members, {
      id,
      business_id: businessId,
      created_at: new Date().toISOString(),
      created_by: createdBy,
      version: 1,
      field_meta: {},
      user_id: userId,
      display_name: displayName,
      phone,
      role_id: roleId,
      status: 'ACTIVE',
      extra_permissions: [],
      revoked_permissions: [],
      pin_hash: pinHash,
    });
    await feed(q, businessId, 'members', id);
    return id;
  }

  // ───────── routes ─────────

  app.get('/health', async () => ({ ok: true, time: new Date().toISOString() }));

  // Businesses are created only by the platform admin (see admin.ts). There is no public sign-up.

  /** Owner/manager: phone + password. Staff: business code + phone + PIN. */
  app.post('/auth/login', async (req) => {
    const b = req.body as { businessCode?: string; phone: string; password?: string; pin?: string; device?: { platform?: string; appVersion?: string } };
    const phone = b?.phone ? normalizePhone(b.phone) : '';
    if (!phone || (!b.password && !b.pin)) throw new HttpError(400, 'Phone and password or PIN are required');
    // PINs are short: limit attempts per phone number.
    const limitKey = `login:${phone}`;
    loginLimiter.check(limitKey);
    const user = (await db.query<{ id: string; password_hash: string | null }>('SELECT id, password_hash FROM users WHERE phone = $1', [phone]))[0];
    const fail = new HttpError(401, 'Phone, PIN or password is not correct');
    if (!user) {
      loginLimiter.fail(limitKey);
      throw fail;
    }
    let businessId: string | undefined;
    if (b.businessCode) {
      businessId = (await db.query<{ id: string }>('SELECT id FROM businesses WHERE business_code = $1', [b.businessCode.trim().toUpperCase()]))[0]?.id;
      if (!businessId) throw new HttpError(404, 'Business code not found');
    }
    const memberships = await db.query<{ business_id: string; pin_hash: string | null; status: string }>(
      `SELECT business_id, pin_hash, status FROM business_memberships WHERE user_id = $1 ${businessId ? 'AND business_id = $2' : ''} ORDER BY created_at`,
      businessId ? [user.id, businessId] : [user.id],
    );
    const m = memberships.find((x) => x.status === 'ACTIVE');
    const ok = !!m && (b.password ? await verifySecret(b.password, user.password_hash) : await verifySecret(b.pin!, m.pin_hash));
    if (!ok || !m) {
      loginLimiter.fail(limitKey);
      throw fail;
    }
    loginLimiter.reset(limitKey);
    await assertBusinessActive(m.business_id);
    const device = await registerDevice(m.business_id, user.id, b.device);
    return issueSession(user.id, m.business_id, device);
  });

  /** Rotating refresh. A reused (already rotated) token revokes the whole device session. */
  app.post('/auth/refresh', async (req) => {
    const { refreshToken } = (req.body ?? {}) as { refreshToken?: string };
    if (!refreshToken) throw new HttpError(400, 'Missing token');
    const row = (
      await db.query<{ id: string; device_id: string; user_id: string; business_id: string; rotated_at: string | null; revoked_at: string | null; expired: boolean }>(
        'SELECT id, device_id, user_id, business_id, rotated_at, revoked_at, expires_at < now() AS expired FROM refresh_tokens WHERE token_hash = $1',
        [sha256(refreshToken)],
      )
    )[0];
    if (!row || row.revoked_at || row.expired) throw new HttpError(401, 'Please log in again');
    if (row.rotated_at) {
      await db.query('UPDATE refresh_tokens SET revoked_at = now() WHERE device_id = $1', [row.device_id]);
      throw new HttpError(401, 'Please log in again');
    }
    const device = (await db.query<{ device_code: string; revoked_at: string | null }>('SELECT device_code, revoked_at FROM devices WHERE id = $1', [row.device_id]))[0];
    if (!device || device.revoked_at) throw new HttpError(401, 'This device has been signed out by the owner');
    await db.query('UPDATE refresh_tokens SET rotated_at = now() WHERE id = $1', [row.id]);
    return issueSession(row.user_id, row.business_id, { id: row.device_id, code: device.device_code });
  });

  app.get('/me', authed, async (req) => {
    const a = req.auth!;
    return { userId: a.userId, businessId: a.businessId, roleCode: a.roleCode, permissions: [...a.permissions] };
  });

  // ───────── sync ─────────

  app.post('/sync/push', authed, async (req) => {
    const body = req.body as PushRequest;
    if (!Array.isArray(body?.ops)) throw new HttpError(400, 'ops must be an array');
    if (body.ops.length > 500) throw new HttpError(413, 'Too many changes in one request');
    return { results: await processPush(db, req.auth!, body.ops) };
  });

  app.get('/sync/pull', authed, async (req) => {
    const q = req.query as { since?: string; limit?: string };
    const since = Math.max(0, Number(q.since ?? 0) || 0);
    const limit = Math.min(1000, Math.max(1, Number(q.limit ?? PULL_PAGE_SIZE) || PULL_PAGE_SIZE));
    return processPull(db, req.auth!, since, limit);
  });

  // ───────── team (online only: involves credentials) ─────────

  app.get('/team/members', authed, async (req) => {
    need(req, 'team.manage');
    return db.query(
      `SELECT m.id, m.user_id, m.display_name, m.phone, m.status, r.code AS role_code, r.name AS role_name,
              (SELECT MAX(last_seen_at) FROM devices d WHERE d.user_id = m.user_id AND d.business_id = m.business_id) AS last_seen_at
         FROM business_memberships m JOIN roles r ON r.id = m.role_id WHERE m.business_id = $1 ORDER BY m.display_name`,
      [req.auth!.businessId],
    );
  });

  app.post('/team/members', authed, async (req) => {
    need(req, 'team.manage');
    const b = req.body as { name: string; phone: string; roleCode?: string; roleId?: string; pin: string };
    const phone = b?.phone?.replace(/\s+/g, '');
    if (!b?.name?.trim() || !phone) throw new HttpError(400, 'Name and phone are required');
    if (!/^\d{4,6}$/.test(b.pin ?? '')) throw new HttpError(400, 'PIN must be 4 to 6 digits');
    const a = req.auth!;
    const role = (
      await db.query<{ id: string; code: string | null }>(
        'SELECT id, code FROM roles WHERE business_id = $1 AND (id::text = $2 OR code = $3)',
        [a.businessId, b.roleId ?? '', b.roleCode ?? ''],
      )
    )[0];
    if (!role) throw new HttpError(400, 'Choose a role');
    if (role.code === 'OWNER' && a.roleCode !== 'OWNER') throw new HttpError(403, 'Only the owner can add another owner');
    const pinHash = await hashSecret(b.pin);
    const memberId = await db.tx(
      async (q) => {
        let user = (await q.query<{ id: string }>('SELECT id FROM users WHERE phone = $1', [phone]))[0];
        if (!user) {
          user = { id: uuidv7() };
          await q.query('INSERT INTO users (id, name, phone) VALUES ($1, $2, $3)', [user.id, b.name.trim(), phone]);
        }
        const dup = await q.query('SELECT 1 FROM business_memberships WHERE business_id = $1 AND user_id = $2', [a.businessId, user.id]);
        if (dup.length > 0) throw new HttpError(409, 'This phone number is already in your team');
        await assertSeatAvailable(q, a.businessId);
        return createMembership(q, a.businessId, user.id, role.id, b.name.trim(), phone, pinHash, a.userId);
      },
      { businessId: a.businessId },
    );
    return { memberId };
  });

  app.patch('/team/members/:id', authed, async (req) => {
    need(req, 'team.manage');
    const a = req.auth!;
    const { id } = req.params as { id: string };
    const b = req.body as { status?: 'ACTIVE' | 'DEACTIVATED'; roleId?: string; pin?: string; extraPermissions?: string[]; revokedPermissions?: string[] };
    const m = (await db.query<{ id: string; user_id: string; version: number }>('SELECT id, user_id, version FROM business_memberships WHERE id = $1 AND business_id = $2', [id, a.businessId]))[0];
    if (!m) throw new HttpError(404, 'Not found');
    if (m.user_id === a.userId && b.status === 'DEACTIVATED') throw new HttpError(400, 'You cannot deactivate yourself');
    const changes: Record<string, unknown> = { version: Number(m.version) + 1, updated_at: new Date().toISOString(), updated_by: a.userId };
    if (b.status) changes.status = b.status;
    if (b.status === 'ACTIVE') {
      const cur = (await db.query<{ status: string }>('SELECT status FROM business_memberships WHERE id = $1', [id]))[0];
      if (cur?.status !== 'ACTIVE') await assertSeatAvailable(db, a.businessId);
    }
    if (b.roleId) changes.role_id = b.roleId;
    if (b.extraPermissions) changes.extra_permissions = b.extraPermissions;
    if (b.revokedPermissions) changes.revoked_permissions = b.revokedPermissions;
    if (b.pin) {
      if (!/^\d{4,6}$/.test(b.pin)) throw new HttpError(400, 'PIN must be 4 to 6 digits');
      changes.pin_hash = await hashSecret(b.pin);
    }
    await db.tx(
      async (q) => {
        await updateRow(q, ENTITIES.members, id, a.businessId, changes);
        await feed(q, a.businessId, 'members', id);
        await insertRow(q, ENTITIES.audit_log, {
          id: uuidv7(),
          business_id: a.businessId,
          created_at: new Date().toISOString(),
          created_by: a.userId,
          device_id: a.deviceId,
          action: 'member.update',
          entity: 'members',
          entity_id: id,
          after: { ...changes, pin_hash: b.pin ? '(changed)' : undefined },
        });
        if (b.status === 'DEACTIVATED') {
          await q.query(
            `UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND business_id = $2 AND revoked_at IS NULL`,
            [m.user_id, a.businessId],
          );
        }
      },
      { businessId: a.businessId },
    );
    return { ok: true };
  });

  app.post('/devices/:id/revoke', authed, async (req) => {
    need(req, 'team.manage');
    const { id } = req.params as { id: string };
    await db.query('UPDATE devices SET revoked_at = now() WHERE id = $1 AND business_id = $2', [id, req.auth!.businessId]);
    await db.query('UPDATE refresh_tokens SET revoked_at = now() WHERE device_id = $1', [id]);
    return { ok: true };
  });

  // ───────── conflicts (PRD §17.5) ─────────

  app.get('/conflicts', authed, async (req) => {
    need(req, 'conflicts.resolve');
    return db.query(
      `SELECT c.*, m.display_name AS client_user_name FROM sync_conflicts c
         LEFT JOIN business_memberships m ON m.user_id = c.client_user_id AND m.business_id = c.business_id
        WHERE c.business_id = $1 AND c.status = 'OPEN' ORDER BY c.created_at`,
      [req.auth!.businessId],
    );
  });

  app.post('/conflicts/:id/resolve', authed, async (req) => {
    need(req, 'conflicts.resolve');
    const a = req.auth!;
    const { id } = req.params as { id: string };
    const { keep } = req.body as { keep: 'server' | 'client' };
    await db.tx(
      async (q) => {
        const c = (await q.query<{ entity: string; entity_id: string; field: string; client_value: unknown; status: string; version: number }>(
          'SELECT entity, entity_id, field, client_value, status, version FROM sync_conflicts WHERE id = $1 AND business_id = $2 FOR UPDATE',
          [id, a.businessId],
        ))[0];
        if (!c) throw new HttpError(404, 'Not found');
        if (c.status !== 'OPEN') return;
        if (keep === 'client') {
          const def = (ENTITIES as Record<string, (typeof ENTITIES)[keyof typeof ENTITIES]>)[c.entity];
          const row = (await q.query<Record<string, unknown>>(`SELECT version, field_meta FROM ${def.table} WHERE id = $1 AND business_id = $2 FOR UPDATE`, [c.entity_id, a.businessId]))[0];
          const version = Number(row.version) + 1;
          const fm = { ...((row.field_meta as Record<string, unknown>) ?? {}), [c.field]: [version, a.deviceId] };
          await updateRow(q, def, c.entity_id, a.businessId, { [c.field]: c.client_value, version, field_meta: fm, updated_at: new Date().toISOString(), updated_by: a.userId });
          await feed(q, a.businessId, c.entity, c.entity_id);
        }
        await updateRow(q, ENTITIES.sync_conflicts, id, a.businessId, {
          status: 'RESOLVED',
          resolution: keep,
          resolved_by: a.userId,
          resolved_at: new Date().toISOString(),
          version: Number(c.version) + 1,
        });
        await feed(q, a.businessId, 'sync_conflicts', id);
      },
      { businessId: a.businessId },
    );
    return { ok: true };
  });

  // ───────── backup (PRD §18) ─────────

  app.post('/backup/export', authed, async (req) => {
    need(req, 'backup.manage');
    return exportBackup(db, req.auth!.businessId, req.auth!.userId, opts.backupKey, 'MANUAL');
  });

  /** Full data export for the owner's own backup (the app saves it to Google Drive via the share sheet). */
  app.get('/backup/download', authed, async (req, reply) => {
    need(req, 'backup.manage');
    const biz = (await db.query<{ business_code: string }>('SELECT business_code FROM businesses WHERE id = $1', [req.auth!.businessId]))[0];
    reply.header('content-disposition', `attachment; filename="${biz.business_code}-backup-${new Date().toISOString().slice(0, 10)}.json"`);
    return exportBusiness(db, req.auth!.businessId);
  });

  app.get('/backup', authed, async (req) => {
    need(req, 'backup.manage');
    return db.query('SELECT id, kind, size_bytes, sha256, created_at, drive_file_id FROM backups WHERE business_id = $1 ORDER BY created_at DESC LIMIT 50', [
      req.auth!.businessId,
    ]);
  });

  if (opts.admin) registerAdminRoutes(app, db, opts.admin, opts.jwtSecret);
  return app;
}
