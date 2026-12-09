# Mauli Masale — offline-first business app

Inventory, retail, wholesale orders, village-wise delivery and payments for small businesses.
It works without internet and syncs when a connection returns. Multi-tenant from day one; Mauli Masale (Bhusawal) is the first business.

**Live:** API + provider admin site at https://bsl-store-api.vercel.app/admin (only the provider creates client businesses).

## Documents

| | |
|---|---|
| [docs/01-ARCHITECTURE.md](docs/01-ARCHITECTURE.md) | Stack, inventory model, order/delivery lifecycle, sync protocol, security |
| [docs/02-DATABASE-SCHEMA.md](docs/02-DATABASE-SCHEMA.md) | Tables and conventions ([generated DDL](docs/schema.sql)) |
| [docs/03-UX-SPEC.md](docs/03-UX-SPEC.md) | Screen-by-screen specification |
| [docs/04-IMPLEMENTATION-PLAN.md](docs/04-IMPLEMENTATION-PLAN.md) | Phases, with what is built (✅) and what is next (⬜) |
| [docs/05-OPERATIONS.md](docs/05-OPERATIONS.md) | **Provider guide**: admin site, onboarding clients, locking, hosting, building the APK |

## Layout

```
packages/core          domain rules shared by phone and server (units, money, stock, delivery, ledger, permissions, entity registry)
packages/client-data   phone data layer: SQLite schema, repositories + outbox (atomic), sync client
apps/server            Fastify API + PostgreSQL: auth, sync push/pull, conflicts, team, encrypted backups
apps/mobile            Expo (React Native) app, Android + iOS, English / मराठी / हिंदी
```

## Run it

Requires Node 24.

```bash
npm install
npm test                        # 59 tests, including the PRD acceptance scenarios end to end
npm run typecheck               # all four packages

npm run dev -w @mm/server       # API on http://localhost:4000 (embedded Postgres in ./.data, no setup)
                                # admin site: http://localhost:4000/admin (credentials from apps/server/.env)
npm run deploy:vercel -w @mm/server   # bundle + deploy the API to Vercel production
```

Phone (same Wi-Fi as the PC):

```bash
cd apps/mobile
set EXPO_PUBLIC_API_URL=http://<your-PC-LAN-IP>:4000     # PowerShell: $env:EXPO_PUBLIC_API_URL="http://..."
npx expo run:android           # development build (camera, SQLite, background tasks need it, not Expo Go)
```

Production server: set `DATABASE_URL`, `JWT_SECRET` and `BACKUP_MASTER_KEY` (see `.env.example`). Use a non-superuser Postgres role so row-level security applies.

## Key rules the code enforces

- Stock is the sum of stock movements, never a typed-in number. Drafts don't move stock; loading moves Store → Vehicle; delivery takes from the Vehicle.
- Every write, its stock/ledger facts, audit row and outbox entry commit in one SQLite transaction.
- The server is idempotent on operation id: retries never duplicate sales, purchases or payments.
- Concurrent offline edits to the same field are flagged for the owner. They are never silently overwritten.
- Finalized bills are frozen; corrections are new entries.
- Every query is scoped to the business from the login token; Postgres RLS is a second guard.
