/**
 * Vercel Function entry. Bundled by scripts/build-vercel.mjs into deploy/vercel/api/index.mjs.
 * One Fastify instance and one Postgres pool per function instance (shared across concurrent requests on Fluid compute).
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { attachDatabasePool } from '@vercel/functions';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app';
import { openPostgres } from './db/db';
import { migrate } from './db/schema';

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
}

let ready: Promise<FastifyInstance> | null = null;

async function init(): Promise<FastifyInstance> {
  const url = process.env.DATABASE_URL_POOLED ?? process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
  if (!url) throw new Error('Missing DATABASE_URL');
  const db = await openPostgres(url, { max: 5, onPool: (pool) => attachDatabasePool(pool as Parameters<typeof attachDatabasePool>[0]) });
  await migrate(db);
  const app = buildApp({
    db,
    jwtSecret: required('JWT_SECRET'),
    backupKey: required('BACKUP_MASTER_KEY'),
    admin: { username: process.env.ADMIN_USERNAME ?? 'admin', passwordHash: required('ADMIN_PASSWORD_HASH') },
    logger: true,
  });
  app.get('/', async (_req, reply) => reply.redirect('/admin'));
  await app.ready();
  return app;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  ready ??= init().catch((e) => {
    ready = null; // retry on next request
    throw e;
  });
  const app = await ready;
  app.server.emit('request', req, res);
}
