# 02 — Database Schema

**Single source of truth:** the entity registry in [`packages/core/src/entities.ts`](../packages/core/src/entities.ts).
Both the server PostgreSQL DDL ([`apps/server/src/db/schema.ts`](../apps/server/src/db/schema.ts), adds FKs, CHECKs, unique indexes and row-level security) and the device SQLite DDL ([`packages/client-data/src/schema.ts`](../packages/client-data/src/schema.ts)) are generated from it, so they cannot drift apart. The full generated server DDL is in [`docs/schema.sql`](schema.sql) (`npm run schema:dump -w @mm/server`).

> Implementation notes vs. the tables below: units are a code catalogue (`GLOBAL_UNITS` in `packages/core/src/units.ts`) plus per-variant `unit_conversions`, not a `units` table; derived caches (`stock_balances`, `party_balances`) are not materialised yet — balances are computed with indexed `SUM` queries, which is fast enough at Mauli Masale's volume; `delivery_bill_corrections` is designed but not yet implemented.

## Conventions

| Convention | Rule |
|---|---|
| Primary keys | `id UUID` (UUIDv7, generated on device) |
| Tenant column | `business_id UUID NOT NULL` on **every** business-owned table, first column of every composite index |
| Sync metadata (mutable tables) | `version INT`, `field_versions JSONB`, `created_at`, `created_by`, `updated_at`, `updated_by`, `device_id` |
| Sync metadata (append-only tables) | `created_at`, `created_by`, `device_id` — no `version` (never updated) |
| Quantities | `BIGINT` in base unit of the variant (g / ml / pcs) — column suffix `_base` |
| Money | `BIGINT` paise — column suffix `_paise` |
| Deletion | Master data: `is_active` / `deleted_at`. Facts: **never** deleted; FK `ON DELETE RESTRICT` |
| Enums | `TEXT` + `CHECK` (portable to SQLite, easy to extend) |

Legend: 🔒 append-only (facts) · ✏️ mutable (versioned) · 🌐 platform (not tenant-owned) · 📱 device-only

---

## 1. Platform & identity

| Table | Kind | Key columns |
|---|---|---|
| `businesses` | 🌐 | id, name, category, phone, address, currency (`INR`), timezone (`Asia/Kolkata`), `tax_mode` (`NONE`/`GST`), gstin, `features JSONB` (production, wholesale, retail_billing, barcode, suppliers, customer_credit, vehicle_delivery, multi_warehouse, expiry, tax), `settings JSONB` (mandatory_retail_billing, stale_stock_hours, bill_prefix…), `business_code` (short join code, unique) |
| `users` | 🌐 | id, name, phone (unique), email (unique, null), password_hash, google_sub (null), preferred_language (`en`/`mr`/`hi`) |
| `roles` | ✏️ | id, business_id, name, `is_system` (OWNER, MANAGER, SALES_REP, DELIVERY), `permissions TEXT[]` |
| `business_memberships` | ✏️ | id, business_id, user_id, role_id, `pin_hash`, status (`ACTIVE`/`DEACTIVATED`), `extra_permissions TEXT[]`, `revoked_permissions TEXT[]` — UNIQUE(business_id, user_id) |
| `devices` | 🌐 | id, business_id, user_id, `device_code` (2–3 chars, UNIQUE per business), platform, app_version, last_seen_at, `revoked_at` |
| `refresh_tokens` | 🌐 | id, device_id, user_id, token_hash, expires_at, rotated_at, revoked_at |

Permission catalogue (excerpt) — full list in `packages/core/src/permissions.ts`:
`dashboard.owner, products.view, products.manage, prices.view_purchase, stock.view, stock.adjust, purchases.manage, suppliers.manage, retail.sell, retail.bill, retailers.view, retailers.manage, retailers.view_balance, orders.create, orders.edit, orders.confirm, orders.cancel, delivery.plan, delivery.execute, delivery.rate_change, payments.collect, payments.view_all, production.manage, reports.basic, reports.financial, team.manage, settings.manage, audit.view, conflicts.resolve, backup.manage`

## 2. Catalogue

| Table | Kind | Key columns |
|---|---|---|
| `categories` | ✏️ | id, business_id, name, name_local JSONB (`{"mr":"मसाले","hi":"मसाले"}`), parent_id, sort_order, is_active |
| `units` | ✏️ | id, business_id (NULL = global), code (`kg`,`g`,`l`,`ml`,`pcs`,`packet`,`box`,`dozen`,`bag`), name, `dimension` (`MASS`/`VOLUME`/`COUNT`), `factor_to_base` (kg=1000, g=1, l=1000, ml=1, pcs=1, dozen=12), is_base |
| `products` | ✏️ | id, business_id, name, name_local JSONB, category_id, `source` (`IN_HOUSE`/`EXTERNAL`/`LOCAL_THIRD_PARTY`), `kind` (`FINISHED`/`RAW_MATERIAL`/`TRADED`), brand, description, image_url, default_supplier_id, is_active |
| `product_variants` | ✏️ | id, business_id, product_id, name (e.g. "100 g"), sku (UNIQUE per business), `base_unit` (`g`/`ml`/`pcs`), `pack_size_base` (100 for a 100 g packet; NULL if sold loose), purchase_price_paise, retail_price_paise, wholesale_price_paise, mrp_paise, tax_rate_bp (basis points), min_stock_base, track_expiry, is_active. *Every product has ≥1 variant; "loose" items have one variant.* |
| `unit_conversions` | ✏️ | id, business_id, variant_id, unit_code (`box`), factor_to_base (`24`) — product-specific packaging units |
| `barcodes` | ✏️ | id, business_id, variant_id, code — UNIQUE(business_id, code) |

## 3. Locations & inventory

| Table | Kind | Key columns |
|---|---|---|
| `stock_locations` | ✏️ | id, business_id, name, `type` (`STORE`/`WAREHOUSE`/`VEHICLE`/`OTHER`), vehicle_number, is_default, is_active |
| `stock_movements` | 🔒 | id, business_id, variant_id, location_id, `qty_delta_base` (signed), `type` (`PURCHASE_RECEIVED`, `RETAIL_SALE`, `WHOLESALE_DELIVERY`, `PRODUCTION_CONSUMPTION`, `PRODUCTION_OUTPUT`, `CUSTOMER_RETURN`, `SUPPLIER_RETURN`, `DAMAGED`, `EXPIRED`, `ADJUSTMENT`, `TRANSFER_OUT`, `TRANSFER_IN`, `OPENING_STOCK`, `DELIVERY_SHORTAGE`), `ref_type`, `ref_id`, `transfer_id`, unit_cost_paise, batch_no, expiry_date, `reverses_id` (for corrections), note, occurred_at, created_by, device_id |
| `stock_balances` | 📱/cache | (business_id, variant_id, location_id) PK, qty_base, last_movement_at — **derived**, rebuilt from movements |

Indexes: `stock_movements(business_id, variant_id, location_id)`, `(business_id, occurred_at)`, `(business_id, ref_type, ref_id)`.

## 4. Parties

| Table | Kind | Key columns |
|---|---|---|
| `areas` | ✏️ | id, business_id, name, name_local, `level` (`DISTRICT`/`TALUKA`/`VILLAGE`/`ZONE`), parent_id — configurable hierarchy (Jalgaon → Bhusawal → Savda) |
| `retailers` | ✏️ | id, business_id, code, shop_name, owner_name, phone, address, `area_id` (village), gps_lat, gps_lng, assigned_rep_user_id, payment_terms_days, credit_limit_paise, opening_balance_paise, notes, is_active |
| `suppliers` | ✏️ | id, business_id, name, phone, address, gstin, supplier_type, payment_terms_days, opening_balance_paise, notes, is_active |

## 5. Purchases

| Table | Kind | Key columns |
|---|---|---|
| `purchases` | ✏️ | id, business_id, number, supplier_id, invoice_no, purchase_date, `status` (`DRAFT`/`ORDERED`/`PARTIALLY_RECEIVED`/`RECEIVED`/`CANCELLED`), subtotal_paise, discount_paise, tax_paise, charges_paise, total_paise, receiving_location_id, notes, finalized_at |
| `purchase_items` | ✏️ | id, business_id, purchase_id, variant_id, qty_base, received_qty_base, rate_paise (per *entered* unit), entered_unit, discount_paise, tax_rate_bp, line_total_paise |
| `purchase_receipts` | 🔒 | id, business_id, purchase_id, received_at, note — each receipt emits `PURCHASE_RECEIVED` movements (supports partial receipts) |

## 6. Retail

| Table | Kind | Key columns |
|---|---|---|
| `retail_sales` | 🔒 | id, business_id, number, `mode` (`STOCK_OUT` quick / `BILL` invoice), customer_name, customer_phone, total_paise (0 allowed for stock-out), payment_mode, location_id, sold_at, note |
| `retail_sale_items` | 🔒 | id, business_id, sale_id, variant_id, qty_base, entered_qty, entered_unit, rate_paise, line_total_paise |

Corrections: a reversing `retail_sales` row with `reverses_id`.

## 7. Wholesale orders

| Table | Kind | Key columns |
|---|---|---|
| `sales_orders` | ✏️ | id, business_id, number, retailer_id, area_id (denormalised from retailer at creation for grouping), rep_user_id, `status` (see state machine), order_date, `parent_order_id` (backorders), subtotal_paise, discount_paise, total_paise, notes, confirmed_at, cancelled_at, cancel_reason |
| `sales_order_items` | ✏️ | id, business_id, order_id, variant_id, qty_base, entered_qty, entered_unit, rate_paise (per `entered_unit`, see note), discount_paise, line_total_paise, is_removed |
| `order_events` | 🔒 | id, business_id, order_id, `from_status`, `to_status`, `action`, payload JSONB (diff of lines), reason, created_by, created_at — **full audit history of edits** |

> Rate convention: `rate_paise` is per **display unit** (`entered_unit`, e.g. ₹180/kg → 18000 with unit `kg`). Line total = `round(qty_base / factor(entered_unit) × rate_paise)` — computed by `packages/core/money.ts`.

## 8. Delivery

| Table | Kind | Key columns |
|---|---|---|
| `delivery_trips` | ✏️ | id, business_id, number, trip_date, area_ids UUID[], vehicle_location_id, driver_user_id, helper_user_ids UUID[], `status` (`PLANNED`/`LOADING`/`LOADED`/`IN_PROGRESS`/`RETURNING`/`CLOSED`/`CANCELLED`), shortages_acknowledged_at, closed_at, notes |
| `delivery_bills` | ✏️ | id, business_id, number, trip_id, order_id, retailer_id, `status` (`PENDING`/`DELIVERED`/`PARTIAL`/`NOT_DELIVERED`), delivered_total_paise, discount_paise, signature_url, note, finalized_at — **after `finalized_at` the row is frozen**; corrections via `delivery_bill_corrections` |
| `delivery_items` | ✏️ | id, business_id, bill_id, order_item_id, variant_id, ordered_qty_base, delivered_qty_base, `outcome` (`DELIVERED`/`PARTIAL`/`NOT_AVAILABLE`/`REFUSED`/`OTHER`), `remainder_action` (`BACKORDER`/`CANCEL`), original_rate_paise, final_rate_paise, entered_unit, line_total_paise, reason |
| `trip_loading` | ✏️ | id, business_id, trip_id, variant_id, required_qty_base, loaded_qty_base, `is_unavailable`, acknowledged_shortage |
| `rate_changes` | 🔒 | id, business_id, delivery_item_id / order_item_id, old_rate_paise, new_rate_paise, reason, created_by, created_at |
| `delivery_bill_corrections` | 🔒 | id, business_id, bill_id, reason, before JSONB, after JSONB, approved_by |

## 9. Money

| Table | Kind | Key columns |
|---|---|---|
| `payments` | 🔒 | id, business_id, number, `party_type` (`RETAILER`/`SUPPLIER`), party_id, `direction` (`IN`/`OUT`), amount_paise, `mode` (`CASH`/`UPI`/`BANK`/`CHEQUE`/`OTHER`), reference_no, paid_at, trip_id (cash collection), bill_id (optional allocation), note, `reverses_id` |
| `ledger_entries` | 🔒 | id, business_id, party_type, party_id, `debit_paise`, `credit_paise`, `source_type` (`OPENING`/`DELIVERY_BILL`/`RETAIL_BILL`/`PURCHASE`/`PAYMENT`/`REVERSAL`/`ADJUSTMENT`), source_id, occurred_at, narration |
| `party_balances` | 📱/cache | (business_id, party_type, party_id) PK, balance_paise — derived |

Retailer balance = Σdebit − Σcredit (positive = retailer owes us). Supplier: purchases are credits, payments OUT are debits (positive = we owe them).

## 10. Production

| Table | Kind | Key columns |
|---|---|---|
| `bom_recipes` | ✏️ | id, business_id, output_variant_id, output_qty_base, name, is_active |
| `bom_lines` | ✏️ | id, business_id, recipe_id, input_variant_id, qty_base |
| `production_batches` | 🔒 | id, business_id, number, recipe_id, output_variant_id, planned_output_base, **actual_output_base**, wastage_base, batch_no, produced_at, cost_paise, note |
| `production_inputs` | 🔒 | id, business_id, batch_id, variant_id, qty_base (actual consumed) |

## 11. Audit, sync, backup

| Table | Kind | Key columns |
|---|---|---|
| `audit_log` | 🔒 | id, business_id, user_id, device_id, action (`product.create`, `order.edit`, `rate.change`, `bill.finalize`, `payment.collect`, `role.change`…), entity, entity_id, before JSONB, after JSONB, reason, created_at |
| `change_feed` | 🌐 server | `seq BIGSERIAL`, business_id, entity, entity_id, snapshot JSONB, changed_at — index (business_id, seq) |
| `processed_ops` | 🌐 server | op_id PK, business_id, device_id, result JSONB, processed_at |
| `sync_conflicts` | ✏️ | id, business_id, entity, entity_id, field, server_value JSONB, client_value JSONB, client_op_id, client_user_id, `status` (`OPEN`/`RESOLVED`), resolution, resolved_by, resolved_at |
| `backups` | 🌐 | id, business_id, kind (`AUTO`/`MANUAL`), storage_url, drive_file_id, size_bytes, sha256, created_at, created_by |
| `sync_ops` | 📱 outbox | op_id PK, entity, entity_id, kind, payload JSON, base_version, status, attempts, last_error, created_at, acked_at, server_seq |
| `sync_state` | 📱 | key PK, value — `cursor`, `last_pull_at`, `last_push_at`, `device_id`, `device_code`, `doc_counter` |

---

## 12. Entity relationship (core)

```
Business 1─* Membership *─1 User          Business 1─* Device
Business 1─* Role
Category 1─* Product 1─* ProductVariant 1─* Barcode
                               │ 1─* UnitConversion
                               ├─* StockMovement *─1 StockLocation
Supplier 1─* Purchase 1─* PurchaseItem *─1 ProductVariant
Area(1)─*Area  Area 1─* Retailer 1─* SalesOrder 1─* SalesOrderItem
                                     │ 1─* OrderEvent
DeliveryTrip 1─* DeliveryBill 1─1 SalesOrder
DeliveryBill 1─* DeliveryItem *─1 SalesOrderItem
DeliveryTrip 1─* TripLoading ;  DeliveryTrip *─1 StockLocation(VEHICLE)
Retailer/Supplier 1─* LedgerEntry ; Payment 1─1 LedgerEntry
Recipe 1─* BomLine ; ProductionBatch 1─* ProductionInput
```

## 13. Mapping to PRD §23 entities

| PRD entity | Table(s) |
|---|---|
| Business, User, BusinessMembership, Role, Permission, Device | `businesses`, `users`, `business_memberships`, `roles` (permissions are a catalogue in code + `roles.permissions`), `devices` |
| Product, ProductVariant, Category, Unit, Barcode | `products`, `product_variants`, `categories`, `units` + `unit_conversions`, `barcodes` |
| Supplier, Purchase, PurchaseItem | `suppliers`, `purchases`, `purchase_items`, `purchase_receipts` |
| Retailer, RetailSale, RetailSaleItem | `retailers` (+`areas`), `retail_sales`, `retail_sale_items` |
| SalesOrder, SalesOrderItem | `sales_orders`, `sales_order_items`, `order_events` |
| DeliveryTrip, DeliveryAssignment, DeliveryBill, DeliveryItem | `delivery_trips` (assignment columns inline), `delivery_bills`, `delivery_items`, `trip_loading`, `rate_changes` |
| StockLocation, StockMovement | `stock_locations`, `stock_movements` |
| Payment, AccountLedger | `payments`, `ledger_entries` |
| ProductionBatch, BillOfMaterials | `production_batches`, `production_inputs`, `bom_recipes`, `bom_lines` |
| AuditLog, SyncOperation, Backup | `audit_log`, `sync_ops` (device) + `processed_ops`/`change_feed` (server), `backups` |
