# 04 — Phased Implementation Plan

Each phase ends with a **demo at Mauli Masale** on real phones. Phases follow PRD §28 but are re-ordered so that the riskiest pieces, offline sync and the stock ledger, are built and tested first. Every later feature then sits on them.

Status legend: ✅ done in repo · 🟡 partly done · ⬜ not started

---

## Phase 0 — Foundations (week 1–2)

| # | Deliverable | Acceptance | Status |
|---|---|---|---|
| 0.1 | Monorepo (npm workspaces): `packages/core`, `packages/client-data`, `apps/server`, `apps/mobile` | `npm test` runs all suites | ✅ |
| 0.2 | `core`: units, money (paise), UUIDv7, permissions & roles, state machines, stock maths, loading calculator, delivery reconciliation, ledger, entity registry | 30 unit tests | ✅ |
| 0.3 | PostgreSQL schema generated from the registry, with FKs, CHECKs and RLS | Applies on clean DB; `docs/schema.sql` | ✅ |
| 0.4 | Auth: register business, owner password / staff PIN login, device registration, rotating refresh tokens with reuse detection | API tests | ✅ |
| 0.5 | Sync: idempotent push, permission checks, field-level conflicts, state-machine validation; tenant-scoped paged pull | Acceptance tests for scenarios 2, 8, 9, 10 | ✅ |
| 0.6 | `client-data`: SQLite schema, repositories writing rows + outbox atomically, sync client with rebase and backoff | 11 integration tests + acceptance | ✅ |
| 0.7 | CI (GitHub Actions): typecheck + tests + server bundle on each PR | `.github/workflows/ci.yml` | ✅ written · ⬜ runs once the repo is on GitHub |

## Phase 1 — Business setup (week 3)

| # | Deliverable | Status |
|---|---|---|
| 1.1 | Mobile shell: Expo Router, role-aware tabs, i18n (en/mr/hi), theme, sync chip | ✅ (Marathi/Hindi copy needs native-speaker review) |
| 1.2 | Onboarding: language → owner / employee login → offline PIN/password unlock. **No self-registration**: the provider creates businesses (see Phase P) | ✅ · Google Sign-In ⬜ |
| 1.3 | Team management: add employee with role + PIN, activate/deactivate | ✅ · custom roles UI ⬜ |
| 1.4 | Products: list, detail, add with variants, opening stock, barcode, edit prices / low-stock level | ✅ |
| 1.5 | Categories & villages | 🟡 created inline from forms · area tree editor ⬜ |
| 1.6 | Retailers (add/view); suppliers list with balance and payments | ✅ |
| 1.7 | **CSV import** for products (with opening stock) and retailers (with villages, opening balances) — in the provider admin site, all-or-nothing with row errors | ✅ |

## Phase 2 — Store operations (week 4–5)

| # | Deliverable | Status |
|---|---|---|
| 2.1 | Quick retail stock-out (frequent chips, unit toggle, multi-line) + optional bill mode + history with reversal | ✅ |
| 2.2 | Purchase entry: draft / received / partial receipt per line, supplier balance, paid-now, purchase history | ✅ |
| 2.3 | Stock list with low / out / negative filters; product movement history | ✅ |
| 2.4 | Stock correction & damaged, reason required | ✅ |
| 2.5 | Owner dashboard | ✅ |
| 2.6 | Basic reports: sales by day (retail / wholesale / cash separate), product-wise | ✅ · stock valuation / village-wise ⬜ |

## Phase 3 — Wholesale distribution (week 6–8)

| # | Deliverable | Status |
|---|---|---|
| 3.1 | New order flow for sales rep (offline), repeat last order | ✅ |
| 3.2 | Order list by status, detail with event timeline, edit with audit, cancel with reason | ✅ |
| 3.3 | Create trip by villages; village grouping; live product requirement | ✅ |
| 3.4 | Loading sheet with shortages + acknowledgement → Store→Vehicle transfer | ✅ |
| 3.5 | Delivery bill: partial qty, not available / refused, backorder vs cancel, rate change with permission + reason | ✅ |
| 3.6 | Payment collection at delivery; retailer ledger | ✅ |
| 3.7 | Trip close: summary, cash by mode, confirm returned quantities, re-queue undelivered | ✅ |
| 3.8 | Cash collection report by employee and mode | ✅ · ⬜ "handed over" marking |

## Phase 4 — Offline & sync hardening (week 9–10)

| # | Deliverable | Status |
|---|---|---|
| 4.1 | Background sync (expo-background-task), NetInfo/foreground/after-write triggers, backoff | ✅ code · ⬜ verified on a real device |
| 4.2 | Conflict review screen (owner) and sync-problems list | ✅ |
| 4.3 | Stale-stock banner and last-sync indicators | ✅ |
| 4.4 | Field test matrix: 4 phones × airplane-mode scripts (scenarios 1, 2, 5, 8) | ⬜ |
| 4.5 | Backups | ✅ Neon point-in-time restore + per-client JSON export in admin site · ⬜ scheduled exports, restore tool, Google Drive copy |
| 4.6 | Reinstall / new-device restore (scenario 9) | ✅ via full pull |
| 4.7 | Load test: 50 tenants × 10 devices × 2k ops/day | ⬜ |
| 4.8 | Row-level pull scoping: drivers receive only their trips/bills/orders, reps only their own orders | ✅ |

## Phase P — Provider platform (added Dec 2026)

| # | Deliverable | Status |
|---|---|---|
| P.1 | Provider admin site (`/admin`, separate credentials, rate-limited login) | ✅ |
| P.2 | Create client business + owner login; reset owner password | ✅ |
| P.3 | Client list: employees active/total, phones, last activity, paid-until (overdue flag) | ✅ |
| P.4 | Lock / unlock a client (HTTP 423 on login, refresh, sync; app shows a locked screen) | ✅ |
| P.5 | Phones stop working after 7 days without reaching the server (enforces locks offline) | ✅ |
| P.6 | Employee-account limit per client | ✅ |
| P.7 | Export and permanently delete a client | ✅ |
| P.8 | Hosted on Vercel (`bsl-store-api.vercel.app`) + Neon Postgres (Singapore) | ✅ |

## Phase 5 — Advanced operations (week 11–14)

Barcode scanning (✅ scan-to-find in pickers; ⬜ assign-unknown-barcode flow) · **production ✅** (recipes, batches with actual output, wastage, cost) · bill sharing ✅ (as text; PDF ⬜) · signature ⬜ · expiry tracking ⬜ · stock valuation ⬜ · advanced reports ⬜ · custom roles UI ⬜ · SQLCipher ⬜ · Google Drive backup ⬜ (needs a Google Cloud OAuth client).

## Phase 6 — SaaS (later, PRD P2)

Web admin panel · subscriptions · WhatsApp orders/bills · route optimisation · GST reports · retailer self-ordering portal · multiple warehouses UI.

---

## Testing strategy

| Level | What | Where |
|---|---|---|
| Unit | All of `packages/core` (pure functions) | `packages/core/test` |
| Integration | Repositories + outbox on real SQLite (`node:sqlite`) | `packages/client-data/test` |
| End-to-end sync | **Real server + real Postgres (PGlite) + 2–3 simulated devices** running PRD acceptance scenarios | `apps/server/test/acceptance.test.ts` |
| Mobile | Typecheck + Expo lint; Maestro flows on a device farm (Phase 4) | `apps/mobile` |
| Field | Scripted airplane-mode sessions at the shop | Phase 4 |

## Acceptance scenarios → automated tests

| PRD scenario | Test |
|---|---|
| 1 Offline order collection | `client-data` — order persists after DB close/reopen |
| 2 Automatic sync | `acceptance` — rep's offline orders visible to manager after sync |
| 3 Village-wise delivery | `core` loading calc + `client-data` trip creation by village |
| 4 Vehicle loading | `client-data` — transfer Store→Vehicle, shortages, rollback on refusal |
| 5 Partial delivery | `client-data` — 10 kg ordered, 7 delivered, 3 backordered, bill = 7 kg |
| 6 Retail stock-out | `client-data` |
| 7 Purchase entry | `client-data` — stock up, supplier balance up |
| 8 Multiple employees offline | `acceptance` — 2 + 3 kg sales from two devices, both survive, replay is idempotent |
| 9 Reinstall | `acceptance` — fresh device pulls everything |
| 10 Tenant isolation | `acceptance` — business B cannot read or write A's rows |

## Running locally

```bash
npm install
npm test                       # all packages
npm run dev -w apps/server     # API on :4000 (PGlite file DB in ./.data)
npm start -w apps/mobile       # Expo dev server; set EXPO_PUBLIC_API_URL to your PC's LAN IP
```
