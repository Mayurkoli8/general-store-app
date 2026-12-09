# 01 — Technical Architecture

Product: offline-first business management & inventory app (multi-tenant SaaS).
First tenant: **Mauli Masale, Bhusawal**.

Core principle from the PRD: *simple UX, reliable business logic, offline-first, accurate data.*

---

## 1. Stack decision

| Layer | Choice | Why |
|---|---|---|
| Mobile app | **Expo (React Native) + TypeScript**, Expo Router | One codebase for Android + iOS; OTA updates via EAS Update (critical for field devices that rarely visit the Play Store); TypeScript shared with backend so business rules are written **once**. |
| Local DB | **SQLite** (`expo-sqlite`, WAL mode) | Relational, transactional, indexed, battle-tested on low-end Android. |
| Shared domain logic | `packages/core` (pure TS, zero deps) | Units, money, stock ledger maths, order state machine, loading calculator, delivery reconciliation, ledger balances, permissions. Runs identically on device and server. |
| Client data layer | `packages/client-data` (driver-agnostic TS) | Local schema, repositories, outbox, sync client. Tested in Node against `node:sqlite`; runs on device via an `expo-sqlite` adapter. |
| Backend | **Node 24 + Fastify** | Small, fast, typed. |
| Server DB | **PostgreSQL 16+** (PGlite in tests/dev) | Relational integrity, row-level security for tenant isolation, `bigserial` change feed. |
| Auth | Own JWT (access 15 min / refresh 90 days, rotating) + bcrypt/scrypt | Works with phone+PIN for shop staff; Google Sign-In added for owners (P1). |
| Backup | Nightly encrypted per-tenant snapshot (AES-256-GCM) → object storage; optional copy to owner's Google Drive (`drive.file` scope) | PRD §18: Drive is **backup only**, never the shared DB. |
| i18n | `i18next` — English, मराठी, हिंदी | Marathi first for Mauli Masale. |

> Why not Flutter (the PRD's suggestion)? Both satisfy the PRD. Expo/TS lets the **same** inventory/ledger/sync code run on device and server and be tested in CI without emulators, which is the riskiest part of this product. Rendering performance on budget Android phones is adequate for form/list-heavy business apps.

---

## 2. System overview

```
┌──────────────────────────── Device (per employee) ────────────────────────────┐
│  UI (Expo Router screens, role-aware nav, i18n)                                │
│        │ reads (instant, local)            │ writes (commands)                 │
│        ▼                                   ▼                                   │
│  Repositories ──────────► SQLite  ◄──── one SQL transaction writes:            │
│  (packages/client-data)   • business tables      1. domain rows                │
│                           • stock_movements      2. stock movements / ledger   │
│                           • ledger_entries       3. audit_log row              │
│                           • audit_log            4. outbox (sync_ops) rows     │
│                           • sync_ops (OUTBOX)                                   │
│                           • sync_state (cursor, last sync time)                 │
│        ▲                                   │                                   │
│        │ apply pulled rows                 │ push pending ops                  │
│  Sync engine (connectivity listener + BackgroundFetch + "Sync now")            │
└────────┼───────────────────────────────────┼───────────────────────────────────┘
         │ HTTPS (TLS 1.2+)                  │
┌────────┼───────────────────────────────────▼───────────────────────────────────┐
│  API (Fastify)                                                                 │
│   /auth/*   /sync/push   /sync/pull   /conflicts/*   /backup/*   /admin/*       │
│   • JWT → (user, business, role, device)   • permission check per op           │
│   • idempotency table processed_ops        • state-machine validation          │
│   • field-version conflict detection       • change_feed append (seq)          │
│                                   │                                            │
│  PostgreSQL (RLS on business_id) ─┘   Backup worker → encrypted snapshots      │
└────────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Data model principles

1. **Tenant scoping.** Every business-owned row carries `business_id`. The server derives `business_id` from the authenticated membership, never from the request body. Postgres **RLS** (`current_setting('app.business_id')`) is a second line of defence.
2. **Client-generated IDs.** All primary keys are **UUIDv7** created on the device (time-ordered, index-friendly, globally unique), so records can be created offline and synced without remapping.
3. **Two kinds of records:**
   - **Append-only facts** — `stock_movements`, `ledger_entries`, `payments`, `audit_log`, `order_events`, `rate_changes`. Never updated, never deleted. Corrections are *new* reversing rows. **These can never conflict** — two offline sales of 2 kg and 3 kg are two rows; both survive.
   - **Mutable documents/master data** — `products`, `retailers`, `suppliers`, `sales_orders` (header + lines), `delivery_trips`, settings. Each row has `version` and `field_versions` (per-field version stamp) for conflict detection.
4. **Derived, never stored-as-truth:** stock on hand, reserved stock, party balances. They are computed from facts. Local `stock_balances` / `party_balances` tables are *caches* rebuilt from the ledger (and verified by a nightly rebuild job on the server).
5. **Units.** Quantities are stored as **integers in the variant's base unit** (g, ml, pcs). `1.5 kg` → `1500` g. No floating-point drift. Conversions (`kg→g = 1000`, `box→pcs = 24` per product) live in `unit_conversions`.
6. **Money** is stored as **integer paise** (`₹175.50` → `17550`).
7. **Soft delete only** for master data (`is_active=false` / `deleted_at`). Financial and stock records are never deleted (PRD §21, rule 14).
8. **Human-readable numbers offline.** Bills/orders get a device-scoped number `ORD-{deviceCode}-{n}` (e.g. `ORD-K3-00042`). `deviceCode` is issued by the server when a device is first registered (first login needs internet anyway — PRD §17.2), and `n` is a per-device counter. Unique without coordination.

---

## 4. Inventory model

```
StockLocation:  STORE (main) | WAREHOUSE | VEHICLE (one per vehicle) | OTHER
StockMovement:  (variant, location, qty_delta_base, type, ref_type, ref_id, transfer_id?, by, at)

on_hand(variant, location) = Σ qty_delta over movements
reserved(variant)          = Σ open qty on orders in {CONFIRMED, PENDING_PREPARATION, READY_FOR_DELIVERY, ASSIGNED_TO_DELIVERY}
                              that has not yet been loaded onto a vehicle
available(variant)         = on_hand(STORE) − reserved
```

| Event | Movements |
|---|---|
| Purchase received (full/partial) | `+q` at receiving location, type `PURCHASE_RECEIVED` |
| Quick retail stock-out | `−q` at STORE, `RETAIL_SALE` |
| Load vehicle | `−q` STORE + `+q` VEHICLE, both `TRANSFER_OUT`/`TRANSFER_IN`, same `transfer_id` |
| Deliver to retailer | `−q` VEHICLE, `WHOLESALE_DELIVERY` |
| Trip close, goods returned | `−q` VEHICLE + `+q` STORE (`TRANSFER_*`) **after** return confirmation |
| Production | `−q` raw materials `PRODUCTION_CONSUMPTION`; `+q` finished `PRODUCTION_OUTPUT`; wastage recorded on the batch |
| Damage / expiry / adjustment | `−q`/`+q` with reason, permission-gated |
| Customer / supplier return | `+q` / `−q` |

Drafts never move stock. Confirming an order only *reserves* (derived) — no movement. Loading moves stock to the vehicle; delivery takes it out of the vehicle, so stock can't be deducted twice (PRD §13).

---

## 5. Order & delivery lifecycle

```
DRAFT ─confirm─► CONFIRMED ─prepare─► PENDING_PREPARATION ─ready─► READY_FOR_DELIVERY
   │                 │                       │                          │
   └──cancel──┐      └──cancel──┐            └──cancel──┐               ├─assign trip─► ASSIGNED_TO_DELIVERY
              ▼                 ▼                       ▼               │                    │
          CANCELLED ◄──────────────────────────────────────────────────┘        deliver (all) ─► DELIVERED
                                                                                deliver (some)─► PARTIALLY_DELIVERED
```

- Transitions are defined once in `packages/core/orderStateMachine` and enforced on device **and** server.
- After `ASSIGNED_TO_DELIVERY`, order lines are frozen. Changes happen on the **DeliveryBill** (actual qty, actual rate, reason). The original order stays intact for audit (PRD §12.6).
- Each undelivered remainder is either `BACKORDERED` (a new child order in `CONFIRMED` is created referencing the original) or `CANCELLED`, chosen by the employee.
- A finalized DeliveryBill posts a `DEBIT` ledger entry for the delivered value. Corrections post a reversing entry plus a new one — never an edit.

### Vehicle loading calculation

```
required(v)  = Σ over orders in trip of open_qty(v)
available(v) = on_hand(STORE, v)
to_load(v)   = required(v) − loaded(v)
shortage(v)  = max(0, required(v) − loaded(v))   when trip is marked loaded
```
A trip can't move to `IN_PROGRESS` until every shortage is acknowledged (PRD §12.4).

---

## 6. Offline sync protocol

### 6.1 Outbox (device)
Every write command runs in **one SQLite transaction** that writes the domain rows *and* appends `sync_ops`:

```
sync_ops(op_id UUIDv7, entity, entity_id, kind: 'append'|'upsert'|'transition',
         payload JSON, base_version, created_at, status: pending|sent|acked|rejected|conflict,
         attempts, last_error, server_seq)
```
If the app is killed after the commit, the op is still there. Nothing is ever "saved but not queued".

### 6.2 Push — `POST /sync/push`
Body: `{ deviceId, ops: [...] }` (batches of ≤200, in creation order). For each op, inside a DB transaction:
1. **Idempotency:** if `processed_ops(op_id)` exists → return the stored result. Replays never duplicate sales, purchases or payments (PRD rule 16).
2. **Authorize:** role permission for `(entity, kind)`; row-level scope (e.g. delivery staff only on their trips).
3. **Apply:**
   - `append` → `INSERT … ON CONFLICT (id) DO NOTHING`.
   - `upsert` → if row missing, insert. Else for each field in payload: if `field_versions[field] > base_version` and the server value ≠ incoming value → **conflict on that field**. Non-conflicting fields are merged; conflicting fields keep the server value and a `sync_conflicts` row is created for review (PRD §17.5).
   - `transition` → validate against the state machine using the **current server state**. Illegal → `rejected` with a reason the user can read.
4. Append the new row snapshot to `change_feed(business_id, seq bigserial, entity, entity_id, snapshot)`.
5. Record `processed_ops(op_id, result)`.

Response per op: `acked | conflict | rejected`, plus the new `seq`.

### 6.3 Pull — `GET /sync/pull?since=<seq>&limit=500`
Returns latest snapshots of rows with `seq > since`, filtered by role scope, plus `nextSince` and `hasMore`. The client upserts rows; for rows with still-pending local ops it re-applies the pending fields on top (local rebase) so the user doesn't see their unsynced edits flicker away.

### 6.4 Triggers
- Connectivity regained (NetInfo), app foreground, after each local write (debounced 3 s), BackgroundFetch (~15 min, OS-permitting), and **Sync Now**.
- Exponential backoff with jitter on failure: 5 s → 10 → 20 … capped at 15 min.

### 6.5 Status shown to the user
`Synced · Syncing… · Waiting for internet · N changes pending · Sync failed (retrying) · Conflict needs attention` — plus **"Last synced 2 h ago"**. When last sync is older than a threshold (default 6 h), stock screens show a *"Stock may be outdated"* banner (PRD §17.6).

### 6.6 Initial download & reinstall
Fresh device: login (online) → register device → `pull since=0` in pages → ready. Pending local ops can't be lost by reinstall only if they were synced; the UI warns before logout/uninstall paths if `pending > 0`.

---

## 7. Security

| Concern | Control |
|---|---|
| Tenant isolation | `business_id` from JWT membership; every query filtered; Postgres RLS; tests that try cross-tenant reads/writes (acceptance scenario 10). |
| AuthN | Owner: email/phone + password (Google Sign-In in P1). Staff: business code + phone + 6-digit PIN set by owner. scrypt hashes. |
| Offline login | Device stores refresh token in **SecureStore** (Keystore/Keychain) and a PIN verifier (scrypt hash). App unlock with PIN works offline. Network loss never logs out (PRD §17.2). |
| Sessions | Per-device refresh tokens; owner can revoke a device or deactivate an employee → refresh fails on next online contact; local data wiped on revocation response. |
| AuthZ | Permission strings (`orders.create`, `delivery.rate_change`, `reports.financial`, …) bundled into roles; custom roles supported. Checked in UI *and* on server. |
| Local data | SQLite in app sandbox; SQLCipher build flag for P1 on shared devices. |
| Transport | HTTPS only, HSTS. |
| Audit | `audit_log` append-only on device & server: who, device, what, before/after, reason. |
| Backups | AES-256-GCM per tenant, key per tenant wrapped by a KMS master key. |

---

## 8. Repository layout

```
/docs                         ← this document set
/packages/core                ← pure domain logic + types (shared)
/packages/client-data         ← local schema, repositories, outbox, sync client (shared, driver-agnostic)
/apps/server                  ← Fastify API, migrations, sync, auth, backup
/apps/mobile                  ← Expo app (screens, navigation, i18n, expo-sqlite adapter)
```

## 9. Deployment (initial)

- API: one container (Fastify) on any managed host in Mumbai region (low latency for Maharashtra); managed Postgres with PITR.
- Mobile: EAS Build → Play Store internal track first (Mauli Masale staff phones are Android), TestFlight for iOS.
- OTA: EAS Update channel per environment.
- Observability: structured logs (pino), sync success-rate metric, per-tenant op counts (PRD §29).

## 10. Key risks & mitigations

| Risk | Mitigation |
|---|---|
| Two employees sell the last 2 kg offline | Allowed (both facts kept); stock goes negative; dashboard shows *negative stock* alert for reconciliation. We never block a real-world sale because of stale data. |
| Clock skew on devices | Ordering uses server `seq`; device timestamps are informational. |
| Long offline periods (village trips) | Outbox has no size limit; pull is paged; trip data is pre-downloaded when the trip is assigned. |
| Low-end phones | Paged lists, indexed search, no heavy charts on home screen. |
