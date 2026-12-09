/**
 * Platform admin API (the provider: you). Separate credentials and token secret from tenant users,
 * so no business owner or employee token can ever call these routes.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Db } from './db/db';
import { hashSecret, signJwt, verifyJwt, verifySecret } from './auth';
import { PlatformError, createBusiness, deleteBusiness, exportBusiness, normalizePhone } from './platform';
import { feed } from './sync';
import { ADMIN_PAGE } from './adminPage';
import { PRODUCT_TEMPLATE, RETAILER_TEMPLATE, importCsv } from './importCsv';

export interface AdminConfig {
  username: string;
  /** scrypt hash (see `npm run admin:hash -w @mm/server`). Empty disables the admin. */
  passwordHash: string;
}

/** Simple fixed-window limiter for login endpoints (per IP + key). */
export class LoginLimiter {
  private hits = new Map<string, { n: number; until: number }>();
  constructor(
    private readonly max = 10,
    private readonly windowMs = 15 * 60 * 1000,
  ) {}
  check(key: string) {
    const now = Date.now();
    const h = this.hits.get(key);
    if (h && h.until > now && h.n >= this.max) throw new PlatformError(429, 'Too many attempts. Try again in 15 minutes.');
  }
  fail(key: string) {
    const now = Date.now();
    const h = this.hits.get(key);
    if (!h || h.until <= now) this.hits.set(key, { n: 1, until: now + this.windowMs });
    else h.n++;
  }
  reset(key: string) {
    this.hits.delete(key);
  }
}

const sameString = (a: string, b: string) => {
  const x = createHmac('sha256', 'cmp').update(a).digest();
  const y = createHmac('sha256', 'cmp').update(b).digest();
  return timingSafeEqual(x, y);
};

export function registerAdminRoutes(app: FastifyInstance, db: Db, cfg: AdminConfig, jwtSecret: string) {
  const adminSecret = `${jwtSecret}::platform-admin`;
  const limiter = new LoginLimiter(8);

  const requireAdmin = async (req: FastifyRequest) => {
    const h = req.headers.authorization;
    const claims = h?.startsWith('Bearer ') ? verifyJwt(h.slice(7), adminSecret) : null;
    if (!claims || claims.sub !== 'platform-admin') throw new PlatformError(401, 'Please log in');
  };
  const guarded = { preHandler: requireAdmin };

  app.get('/admin', async (_req, reply) => {
    reply.header('content-type', 'text/html; charset=utf-8');
    reply.header('x-frame-options', 'DENY');
    reply.header('cache-control', 'no-store');
    reply.header('content-security-policy', "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'");
    return ADMIN_PAGE;
  });

  app.post('/admin/api/login', async (req) => {
    const { username, password } = (req.body ?? {}) as { username?: string; password?: string };
    const key = `admin:${req.ip}`;
    limiter.check(key);
    const ok = !!cfg.passwordHash && sameString(username ?? '', cfg.username) && (await verifySecret(password ?? '', cfg.passwordHash));
    if (!ok) {
      limiter.fail(key);
      throw new PlatformError(401, 'Wrong username or password');
    }
    limiter.reset(key);
    return { token: signJwt({ sub: 'platform-admin', bid: 'platform', did: 'admin' }, adminSecret, 8 * 3600) };
  });

  app.get('/admin/api/businesses', guarded, async () => {
    return db.query(
      `SELECT b.id, b.name, b.business_code, b.category, b.address AS city, b.status, b.lock_reason, b.locked_at, b.max_users, b.paid_until,
              b.platform_notes, b.created_at,
              (SELECT display_name FROM business_memberships m JOIN roles r ON r.id = m.role_id WHERE m.business_id = b.id AND r.code = 'OWNER' ORDER BY m.created_at LIMIT 1) AS owner_name,
              (SELECT phone FROM business_memberships m JOIN roles r ON r.id = m.role_id WHERE m.business_id = b.id AND r.code = 'OWNER' ORDER BY m.created_at LIMIT 1) AS owner_phone,
              (SELECT COUNT(*)::int FROM business_memberships m WHERE m.business_id = b.id) AS users_total,
              (SELECT COUNT(*)::int FROM business_memberships m WHERE m.business_id = b.id AND m.status = 'ACTIVE') AS users_active,
              (SELECT COUNT(*)::int FROM devices d WHERE d.business_id = b.id AND d.revoked_at IS NULL) AS devices,
              (SELECT MAX(last_seen_at) FROM devices d WHERE d.business_id = b.id) AS last_seen_at
         FROM businesses b ORDER BY b.created_at DESC`,
    );
  });

  app.get('/admin/api/businesses/:id', guarded, async (req) => {
    const { id } = req.params as { id: string };
    const biz = (await db.query('SELECT id, name, business_code, status, max_users, paid_until, platform_notes, lock_reason, settings FROM businesses WHERE id = $1', [id]))[0];
    if (!biz) throw new PlatformError(404, 'Not found');
    const members = await db.query(
      `SELECT m.id, m.display_name, m.phone, m.status, r.code AS role_code, m.created_at,
              (SELECT MAX(last_seen_at) FROM devices d WHERE d.user_id = m.user_id AND d.business_id = m.business_id) AS last_seen_at,
              (SELECT COUNT(*)::int FROM devices d WHERE d.user_id = m.user_id AND d.business_id = m.business_id AND d.revoked_at IS NULL) AS devices
         FROM business_memberships m JOIN roles r ON r.id = m.role_id WHERE m.business_id = $1 ORDER BY r.code = 'OWNER' DESC, m.display_name`,
      [id],
    );
    const counts = (
      await db.query<Record<string, number>>(
        `SELECT (SELECT COUNT(*)::int FROM products WHERE business_id = $1) AS products,
                (SELECT COUNT(*)::int FROM retailers WHERE business_id = $1) AS retailers,
                (SELECT COUNT(*)::int FROM sales_orders WHERE business_id = $1) AS orders,
                (SELECT COUNT(*)::int FROM retail_sales WHERE business_id = $1) AS retail_sales`,
        [id],
      )
    )[0];
    return { business: biz, members, counts };
  });

  app.post('/admin/api/businesses', guarded, async (req) => {
    const b = (req.body ?? {}) as Record<string, string | number | null>;
    return createBusiness(db, {
      businessName: String(b.businessName ?? ''),
      category: b.category ? String(b.category) : undefined,
      city: b.city ? String(b.city) : undefined,
      ownerName: String(b.ownerName ?? ''),
      ownerPhone: String(b.ownerPhone ?? ''),
      ownerPassword: String(b.ownerPassword ?? ''),
      maxUsers: b.maxUsers ? Number(b.maxUsers) : null,
      paidUntil: b.paidUntil ? String(b.paidUntil) : null,
      notes: b.notes ? String(b.notes) : null,
    });
  });

  /** Lock / unlock, user limit, paid-until date, notes. */
  app.patch('/admin/api/businesses/:id', guarded, async (req) => {
    const { id } = req.params as { id: string };
    const b = (req.body ?? {}) as { status?: 'ACTIVE' | 'LOCKED'; lockReason?: string; maxUsers?: number | null; paidUntil?: string | null; notes?: string | null };
    const sets: string[] = [];
    const params: unknown[] = [];
    const add = (sql: string, v: unknown) => {
      params.push(v);
      sets.push(`${sql} = $${params.length}`);
    };
    if (b.status === 'LOCKED') {
      add('status', 'LOCKED');
      add('lock_reason', b.lockReason || 'Payment pending');
      sets.push('locked_at = now()');
    } else if (b.status === 'ACTIVE') {
      add('status', 'ACTIVE');
      sets.push('lock_reason = NULL', 'locked_at = NULL');
    }
    if ('maxUsers' in b) add('max_users', b.maxUsers ? Number(b.maxUsers) : null);
    if ('paidUntil' in b) add('paid_until', b.paidUntil || null);
    if ('notes' in b) add('platform_notes', b.notes || null);
    if (sets.length === 0) throw new PlatformError(400, 'Nothing to change');
    params.push(id);
    const r = await db.query(`UPDATE businesses SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING id`, params);
    if (r.length === 0) throw new PlatformError(404, 'Not found');
    // No token revocation: every request and refresh checks the lock (HTTP 423), so unlocking works without re-login.
    return { ok: true };
  });

  /**
   * Client branding: brand colour and logo (small PNG/JPEG data URL, resized in the admin page).
   * Stored in businesses.settings.brand and synced to the client's phones.
   */
  app.post('/admin/api/businesses/:id/brand', guarded, async (req) => {
    const { id } = req.params as { id: string };
    const { color, logo } = (req.body ?? {}) as { color?: string | null; logo?: string | null };
    if (color != null && color !== '' && !/^#[0-9a-fA-F]{6}$/.test(color)) throw new PlatformError(400, 'Colour must look like #B45309');
    if (logo != null && logo !== '') {
      if (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(logo)) throw new PlatformError(400, 'Logo must be a PNG or JPEG image');
      if (logo.length > 120_000) throw new PlatformError(400, 'Logo is too large (keep it under about 80 KB)');
    }
    await db.tx(async (q) => {
      const row = (await q.query<{ settings: Record<string, unknown> | null; version: number }>('SELECT settings, version FROM businesses WHERE id = $1 FOR UPDATE', [id]))[0];
      if (!row) throw new PlatformError(404, 'Not found');
      const settings = { ...(row.settings ?? {}) } as Record<string, unknown>;
      const brand = { ...((settings.brand as Record<string, unknown>) ?? {}) };
      if (color !== undefined) brand.color = color || null;
      if (logo !== undefined) brand.logo = logo || null;
      settings.brand = brand;
      await q.query('UPDATE businesses SET settings = $1::jsonb, version = version + 1, updated_at = now() WHERE id = $2', [JSON.stringify(settings), id]);
      await feed(q, id, 'businesses', id);
    });
    return { ok: true };
  });

  app.post('/admin/api/businesses/:id/owner-password', guarded, async (req) => {
    const { id } = req.params as { id: string };
    const { password } = (req.body ?? {}) as { password?: string };
    if (!password || password.length < 6) throw new PlatformError(400, 'Password must be at least 6 characters');
    const owner = (
      await db.query<{ user_id: string }>(
        `SELECT m.user_id FROM business_memberships m JOIN roles r ON r.id = m.role_id WHERE m.business_id = $1 AND r.code = 'OWNER' ORDER BY m.created_at LIMIT 1`,
        [id],
      )
    )[0];
    if (!owner) throw new PlatformError(404, 'Owner not found');
    await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [await hashSecret(password), owner.user_id]);
    await db.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [owner.user_id]);
    return { ok: true };
  });

  /** Change the owner's phone (their login id). */
  app.post('/admin/api/businesses/:id/owner-phone', guarded, async (req) => {
    const { id } = req.params as { id: string };
    const phone = normalizePhone(String((req.body as { phone?: string })?.phone ?? ''));
    if (!phone) throw new PlatformError(400, 'Phone required');
    const owner = (
      await db.query<{ user_id: string; member_id: string; version: number }>(
        `SELECT m.user_id, m.id AS member_id, m.version FROM business_memberships m JOIN roles r ON r.id = m.role_id WHERE m.business_id = $1 AND r.code = 'OWNER' ORDER BY m.created_at LIMIT 1`,
        [id],
      )
    )[0];
    if (!owner) throw new PlatformError(404, 'Owner not found');
    const taken = await db.query('SELECT 1 FROM users WHERE phone = $1 AND id <> $2', [phone, owner.user_id]);
    if (taken.length) throw new PlatformError(409, 'Phone already used');
    await db.tx(async (q) => {
      await q.query('UPDATE users SET phone = $1 WHERE id = $2', [phone, owner.user_id]);
      await q.query('UPDATE business_memberships SET phone = $1, version = version + 1 WHERE id = $2', [phone, owner.member_id]);
      await feed(q, id, 'members', owner.member_id);
    });
    return { ok: true };
  });

  app.get('/admin/api/businesses/:id/export', guarded, async (req, reply) => {
    const { id } = req.params as { id: string };
    const biz = (await db.query<{ business_code: string }>('SELECT business_code FROM businesses WHERE id = $1', [id]))[0];
    if (!biz) throw new PlatformError(404, 'Not found');
    reply.header('content-disposition', `attachment; filename="${biz.business_code}-${new Date().toISOString().slice(0, 10)}.json"`);
    return exportBusiness(db, id);
  });

  /** Bulk onboarding from CSV (products with opening stock, or retailers). All-or-nothing. */
  app.post('/admin/api/businesses/:id/import', guarded, async (req) => {
    const { id } = req.params as { id: string };
    const { kind, csv } = (req.body ?? {}) as { kind?: string; csv?: string };
    if (kind !== 'products' && kind !== 'retailers') throw new PlatformError(400, 'kind must be products or retailers');
    if (!csv?.trim()) throw new PlatformError(400, 'Empty file');
    return importCsv(db, id, kind, csv);
  });

  app.get('/admin/api/templates/:kind', guarded, async (req, reply) => {
    const { kind } = req.params as { kind: string };
    reply.header('content-type', 'text/csv; charset=utf-8');
    reply.header('content-disposition', `attachment; filename="${kind}-template.csv"`);
    return '﻿' + (kind === 'retailers' ? RETAILER_TEMPLATE : PRODUCT_TEMPLATE);
  });

  /** Permanent delete. The caller must repeat the business code. */
  app.delete('/admin/api/businesses/:id', guarded, async (req) => {
    const { id } = req.params as { id: string };
    const { confirmCode } = (req.body ?? {}) as { confirmCode?: string };
    const biz = (await db.query<{ business_code: string }>('SELECT business_code FROM businesses WHERE id = $1', [id]))[0];
    if (!biz) throw new PlatformError(404, 'Not found');
    if ((confirmCode ?? '').trim().toUpperCase() !== biz.business_code) throw new PlatformError(400, 'Type the business code exactly to confirm deletion');
    return deleteBusiness(db, id);
  });
}

/** CLI helper: print a scrypt hash for ADMIN_PASSWORD_HASH. */
export async function hashForEnv(password: string) {
  return hashSecret(password);
}
