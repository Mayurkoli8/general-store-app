import { existsSync, mkdirSync } from 'node:fs';
import { buildApp } from './app';
import { openPglite, openPostgres } from './db/db';
import { migrate } from './db/schema';

// Local development: read apps/server/.env if present (never committed).
if (existsSync('.env')) process.loadEnvFile('.env');

const env = process.env;
const isProd = env.NODE_ENV === 'production';

function secret(name: string, devDefault: string): string {
  const v = env[name];
  if (v) return v;
  if (isProd) throw new Error(`${name} must be set in production`);
  return devDefault;
}

async function main() {
  let db;
  if (env.DATABASE_URL) {
    db = await openPostgres(env.DATABASE_URL);
  } else {
    const dir = env.PGLITE_DIR ?? './.data/pglite';
    mkdirSync(dir, { recursive: true });
    db = await openPglite(dir);
  }
  await migrate(db);
  const app = buildApp({
    db,
    jwtSecret: secret('JWT_SECRET', 'dev-only-jwt-secret-change-me'),
    backupKey: secret('BACKUP_MASTER_KEY', 'dev-only-backup-key-change-me'),
    admin: { username: env.ADMIN_USERNAME ?? 'admin', passwordHash: env.ADMIN_PASSWORD_HASH ?? '' },
    logger: true,
  });
  const port = Number(env.PORT ?? 4000);
  await app.listen({ port, host: '0.0.0.0' });
  if (!env.ADMIN_PASSWORD_HASH) console.warn('ADMIN_PASSWORD_HASH is not set: the /admin site is disabled. Run: npm run admin:hash -w @mm/server');
  const shutdown = async () => {
    await app.close();
    await db.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
