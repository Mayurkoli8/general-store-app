# 03 — Screen-by-Screen UX Specification

Audience for the app: shop staff, sales reps and drivers who may not be comfortable with technical apps, and who often use budget Android phones outdoors with weak networks.

## 0. Global design rules

| Rule | Spec |
|---|---|
| Touch targets | ≥ 56 dp primary buttons, ≥ 48 dp everything else |
| Type | Body 17 sp, labels 15 sp, numbers in lists 20 sp semibold. Noto Sans + Noto Sans Devanagari |
| Contrast | WCAG AA minimum; primary actions use solid fills, not outlines. Works in direct sunlight |
| Colour | Brand turmeric `#B45309` (primary), chilli `#B91C1C` (danger/out of stock), leaf `#15803D` (success/synced), slate text `#1F2937` on `#FFFBF5` |
| Numbers | Quantities shown in the most natural unit: `1.5 kg`, `500 g`, `5 L`, `12 pcs`. Money as `₹4,500` (Indian grouping `₹1,23,456`) |
| Typing | Minimised: search-as-you-type, recent/frequent items first, steppers (− / +) with preset chips (`250 g · 500 g · 1 kg · 5 kg`) |
| Confirmation | One confirm step only for irreversible things (finalize bill, stock adjustment, cancel order). Everything else saves directly with an **Undo** toast (5 s) where safe |
| Feedback | Every save shows a toast: *"Saved on this phone ✓"* — then the sync chip changes to *Synced* when uploaded. Users always know their work is safe locally |
| Language | Language switch in onboarding and More → Language. Product names show local name first if set, English underneath |
| Offline | Never a blocking spinner for network. All screens render from local DB |

### Global sync chip (top-right of every main screen)

| State | Chip | Tap action |
|---|---|---|
| Synced | 🟢 *Synced · 2 min ago* | Sync details sheet |
| Syncing | 🔄 *Syncing…* | — |
| Offline, nothing pending | ⚪ *Offline · Synced 3 h ago* | Explains offline mode |
| Offline / pending | 🟡 *5 changes waiting for internet* | List pending changes |
| Failed | 🟠 *Sync failed · retrying* | Error + **Sync now** |
| Conflict | 🔴 *Needs attention (1)* | Conflict list (owner/manager) |

**Stale stock banner** (inventory, loading, retail screens) when last sync > `stale_stock_hours` (default 6): *"Stock last updated 9 h ago. Other staff's sales may not be counted yet."*

### Navigation (bottom tabs, role-adaptive)

| Role | Tab 1 | Tab 2 | Tab 3 | Tab 4 | Tab 5 |
|---|---|---|---|---|---|
| Owner | Home | Stock | Orders | Delivery | More |
| Manager | Home | Stock | Orders | Delivery | More |
| Sales rep | Home | Retailers | Orders | — | More |
| Delivery | Home (My trips) | — | — | Delivery | More |

Tabs the role can't use are not rendered (not disabled — hidden).

---

## A. Onboarding & auth

### A1. Welcome / language
- Three large buttons: **English · मराठी · हिंदी**. Choice saved and applied immediately.
- Then: **Register my business** / **I am an employee**.

### A2. Register business (online required)
Fields, one per step on small screens: Business name · Your name · Phone · Password · Business category (chips: Spices, Grocery, Dry fruits, Distributor, General store, Manufacturer, Other) · City.
- Feature toggles prefilled from category (e.g. *Spices* → production, wholesale, delivery on). Editable later.
- Result screen shows **Business code** (e.g. `MAULI7`) with *Share with staff* button.

### A3. Employee login (online first time)
Business code · Phone · 6-digit PIN (number pad, large). After success: device registered, initial download progress (*"Downloading products 120/480"*).

### A4. PIN unlock (offline-capable)
Shown on app open after first login. Number pad, name of user shown. *Forgot PIN → ask owner*. Works without internet. No forced logout on network loss.

---

## B. Home (dashboard) — role-specific, all from local DB

### B1. Owner / Manager home
1. Sync chip + business name.
2. **Quick actions grid** (2×3 big tiles): New Sale · New Order · Add Purchase · Update Stock · Create Delivery · Pending Payments.
3. **Today** cards: Retail sales ₹ · Wholesale delivered ₹ · Cash collected ₹ (three separate figures — revenue ≠ cash, PRD §16.5).
4. **Attention** list (only rows with count > 0): Low stock (n) · Out of stock (n) · Negative stock (n) · Orders to prepare (n) · Ready for delivery (n) · Trips in progress (n) · Conflicts (n).
5. **Outstanding**: total receivable from retailers, top 5 retailers by balance.

### B2. Sales rep home
- **New Order** (huge primary button).
- *My orders today* (count, ₹ total), *Waiting to sync* count.
- My retailers list grouped by village, search on top.

### B3. Delivery home
- **Today's trips** cards: Trip number · villages · status · progress bar (`6/11 delivered`).
- Cash collected today ₹ (for hand-over).

---

## C. Stock (inventory)

### C1. Stock list
- Search bar (name, local name, SKU, barcode) + 📷 scan button.
- Filter chips: All · Low · Out · Negative · category chips.
- Row: product name (local + English), variant, **available qty** (large), small "reserved 3 kg" if any, coloured dot (green ok / amber low / red out).
- FAB: **+ Product** (if `products.manage`).

### C2. Product detail
- Header: name, category, source badge (In-house / Brand / Local).
- Stock by location (Store 45 kg · Vehicle 1: 12 kg).
- Numbers: on hand, reserved, available, purchased, sold, delivered, returned, damaged, stock value (if `prices.view_purchase`).
- Prices: retail, wholesale, purchase (permission-gated).
- **History** tab: movement list — date, type icon, ±qty, *by Ramesh*, reason, running balance (before → after). Never editable.
- Actions: **Adjust stock** · **Mark damaged** · Edit product · Assign barcode.

### C3. Add / edit product
Name · Local name (Marathi) · Category · Source (In-house / Purchased brand / Local third-party) · Kind (Finished / Raw material / Traded) · Brand · Base unit (g / ml / pcs) · Variants table (name, pack size, retail ₹, wholesale ₹, purchase ₹, min stock, barcode) · Opening stock per variant (creates `OPENING_STOCK` movement) · Active toggle.

### C4. Stock adjustment
Product → current qty → new counted qty **or** ± delta → reason (required: Count correction / Damaged / Expired / Other + note). Confirm sheet shows *"Store stock: 45 kg → 43.5 kg"*.

### C5. Barcode scanner (P1)
Full-screen camera, scan line. Found → returns product to caller. Unknown → *"New barcode. Assign to product / Create product"*.

---

## D. Retail

### D1. Quick retail stock-out (most-used screen in the shop)
- Top: frequent products as big chips (top 12 by last 30 days).
- Search / scan.
- Tapping a product opens **quantity sheet**: unit toggle (kg / g), numeric pad, preset chips, *Add*.
- Cart list: product · qty · remove (✕). Editable qty inline.
- Bottom bar: **Save stock-out (5 items)**. Optional: *Make a bill instead* (if retail billing enabled) → D2.
- After save: toast *"Stock reduced for 5 items"*, cart clears, stays on screen for next entry.

### D2. Retail bill
Same cart + rates prefilled from retail price, customer name/phone (optional), discount, payment mode, **Save & share** (PDF/WhatsApp share sheet, P1).

### D3. Retail history
List by day with totals; tap to view; *Reverse* (permission, reason required → reversing entry).

---

## E. Purchases

### E1. Purchase list
Filters: supplier, date range, product, payment status. Row: supplier, invoice no., date, ₹ total, status badge (Draft / Received / Partial), payment badge (Paid / Partial / Unpaid).

### E2. New purchase
Supplier (searchable, + new) · invoice no. · date · lines (product, qty + unit, rate, discount, tax %) · additional charges · computed total · notes.
Buttons: **Save draft** (no stock change — explicitly stated under the button) · **Goods received** (stock increases) · *Received partly* (enter received qty per line).
Payment section: amount paid now + mode → creates payment.

### E3. Supplier list / detail
Balance (we owe ₹), purchase history, payments, **Record payment**.

---

## F. Retailers

### F1. Retailer list
Search (shop, owner, phone, village, code). Group by village (collapsible). Row: shop name, village, balance ₹ (if permitted), last order date.

### F2. Retailer detail
Header: shop, owner, 📞 call button, address, village. Balance card (₹ outstanding, last payment).
Tabs: **Orders** (pending / delivered / cancelled) · **Ledger** (debit/credit table with running balance) · **Info**.
Actions: **New order** · **Record payment** · Edit.

### F3. Add / edit retailer
Shop name · owner · phone · village (picker from area hierarchy, *+ add village*) · address · assigned rep · payment terms · opening balance · 📍 capture GPS (optional).

### F4. Areas (More → Villages & areas)
Tree editor: District → Taluka → Village/Zone. Add / rename / deactivate.

---

## G. Wholesale orders

### G1. Orders list
Segmented: **Draft · Confirmed · To prepare · Ready · On trip · Done**. Filter: village, rep, date. Row: retailer, village, ₹, items count, status, 🟡 if not yet synced.

### G2. New order (sales rep in the field, offline)
1. **Pick retailer** (search, recent first). Shows balance + last order summary (*"Last order 3 Dec: ₹4,500"*) + *Repeat last order* button.
2. **Add products**: catalogue with search/scan/category chips; each row has −/+ stepper and unit; rate shown = wholesale price (editable if `orders.edit`).
3. **Review**: lines, discount, notes, total.
4. **Save** → status *Confirmed* (default; configurable to save as Draft first). Toast *"Order saved on phone"*.

### G3. Order detail
Lines, totals, status timeline (from `order_events`: who/when/what changed). Actions by status & permission: Edit · Confirm · Mark prepared · Cancel (reason) · *View delivery bill*.
After assignment to trip: lines are locked; banner *"This order is on Trip T-K3-0012. Changes happen at delivery."*

---

## H. Delivery

### H1. Trips list
Upcoming / In progress / Closed. **+ New trip** (if `delivery.plan`).

### H2. Create trip (manager)
1. Date · Vehicle (from vehicle locations) · Driver (staff with delivery role).
2. **Pick villages** (multi-select chips). For each village: number of orders and ₹ shown live.
3. Order list auto-filled with all *Confirmed / To prepare / Ready* orders for those villages; untick to exclude.
4. Summary: N retailers, N orders, ₹ total, **products required** table → **Create trip**.

### H3. Village view (PRD §12.2)
Per village: retailers, pending bills, order count, total products, ₹ estimate. Tap retailer → H6.

### H4. Loading sheet (PRD §12.3–12.4)
Table: Product · Required · In store · Loaded · Remaining. Row states: ✅ fully loaded, ⚠️ short, ⛔ unavailable.
- **Mark all loaded** (fills loaded = required, capped at store stock).
- Tap row → enter actual loaded qty / *Not available*.
- Bottom: **Confirm loading** → if shortages: sheet listing shortages with **Acknowledge shortages** (required) → stock transfers Store → Vehicle are written → trip *Loaded*.

### H5. Trip run
List of bills by village, with status chips (Pending / Delivered / Partial / Not delivered), vehicle stock remaining (expandable), cash collected so far.

### H6. Delivery bill (at the shop)
Header: retailer, address, 📞, previous balance.
Lines: product · ordered qty · **delivered qty stepper** (default = ordered) · rate · line ₹. Long-press / ⋯ on a line: *Not available · Refused · Other reason* and *Change rate* (if `delivery.rate_change`: new rate + reason required, old rate shown struck through).
For short lines: choose **Backorder** (default) or **Cancel remainder**.
Bottom: delivered total ₹ · previous balance · **Payment received** (amount + mode chips Cash/UPI/Cheque/Bank) · new balance.
**Finalize delivery** (one confirm) → stock leaves vehicle, ledger debit, payment credit, bill frozen. Optional signature pad + note (P1). Share bill (P1).

### H7. Close trip (PRD §12.9)
Summary: orders assigned / delivered / partial / undelivered; goods loaded vs delivered; **remaining vehicle stock**; cash collected by mode; pending balances.
**Return remaining stock to store** → manager confirms received quantities → transfer Vehicle → Store → trip *Closed*.

---

## I. Payments
- I1 *Pending payments*: retailers with balance > 0, sorted by amount, with overdue days.
- I2 *Record payment*: party, amount (big keypad), mode, reference, date, note.
- I3 *Cash collection report* (per trip / per employee / per day) with **Mark handed over** for owner reconciliation.

## J. Production (feature-flag)
- J1 Recipes: output product + ingredient lines.
- J2 New batch: pick recipe → planned qty → ingredients auto-scaled (editable to actual) → **actual output** (required, not assumed) → wastage → batch no. → **Confirm**.
- J3 Batch history with cost per kg (if purchase costs known).

## K. Reports (date filter on every report: Today · Yesterday · This week · This month · Last month · Custom)
Sales (retail vs wholesale), product-wise, village-wise, retailer-wise, purchases by supplier, stock valuation, low stock, movement history, distribution (orders collected/delivered by rep, by vehicle), financial (revenue, cash collected, receivables, payables, estimated gross margin — **separate figures**).
Footer on every report: *"Includes data synced up to 10:42 today. 3 changes from this phone not yet uploaded."*

## L. More
Team (L1) · Roles & permissions (L2) · Business settings & features (L3) · Villages & areas (F4) · Vehicles & locations · Suppliers · Categories & units · Sync & conflicts (L4) · Backup & restore (L5) · Language · Audit log (L6) · Log out (warns if pending changes).

- **L1 Team**: list of staff with role and last-seen; *Add employee* (name, phone, role, PIN) → share login details; deactivate; reset PIN.
- **L2 Roles**: system roles + *Create custom role* with permission checklist grouped by module.
- **L4 Sync & conflicts**: last sync times, pending list, failed ops with error, **Sync now**; Conflicts: field, *your value* vs *their value*, who/when → *Keep theirs / Use mine*.
- **L5 Backup**: last backup time, *Back up now*, history, *Connect Google Drive*, *Restore* (owner only, with typed confirmation).
- **L6 Audit log**: filter by employee, action, date.
