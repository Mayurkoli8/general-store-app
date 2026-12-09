/**
 * Entity registry: the single definition of every synced, tenant-owned table.
 *
 * Used by:
 *  - the server to generate PostgreSQL DDL, whitelist columns, check permissions and validate ops
 *  - the device to generate SQLite DDL and encode/decode rows
 *
 * kind 'append'  → immutable facts (stock movements, payments, ledger, audit). Insert-only, never conflict.
 * kind 'mutable' → versioned documents. Field-level conflict detection on sync.
 */
import type { Permission } from './permissions';
import { MOVEMENT_TYPES } from './inventory';
import { DELIVERY_OUTCOMES } from './delivery';
import {
  BILL_STATUSES,
  ORDER_STATUSES,
  PURCHASE_STATUSES,
  TRIP_STATUSES,
  type MachineName,
} from './stateMachines';

export type ColType = 'uuid' | 'text' | 'int' | 'bool' | 'json' | 'ts' | 'date' | 'real';

export interface ColSpec {
  type: ColType;
  required?: boolean;
  enum?: readonly string[];
  /** Referenced table (FK on the server). */
  ref?: string;
  default?: string | number | boolean;
}

export type Row = Record<string, unknown>;

export interface EntityDef {
  table: string;
  kind: 'append' | 'mutable';
  columns: Record<string, ColSpec>;
  /** Columns that exist only on the server and are never synced (e.g. pin_hash). */
  serverColumns?: Record<string, ColSpec>;
  /** Any-of. Omitted on serverOnly entities. */
  createPerm?: readonly Permission[];
  updatePerm?: readonly Permission[];
  /** Any-of. Omitted = every member of the business may read. */
  readPerm?: readonly Permission[];
  /** Status column validated with this state machine on update. */
  machine?: MachineName;
  /** When this column is non-null on the stored row, the row is frozen (finalized bills). */
  frozenWhen?: string;
  /** Clients may not push ops for this entity: it changes only through dedicated API endpoints. */
  serverOnly?: boolean;
  indexes?: readonly (readonly string[])[];
  unique?: readonly (readonly string[])[];
  /** Business-rule check shared by device and server. Return an error message or null. */
  validate?: (next: Row, prev: Row | null, perms: ReadonlySet<string>) => string | null;
}

const t = (extra: Partial<ColSpec> = {}): ColSpec => ({ type: 'text', ...extra });
const u = (ref?: string, required = false): ColSpec => ({ type: 'uuid', ref, required });
const i = (extra: Partial<ColSpec> = {}): ColSpec => ({ type: 'int', ...extra });
const b = (def = false): ColSpec => ({ type: 'bool', default: def });
const j = (): ColSpec => ({ type: 'json' });
const ts = (required = false): ColSpec => ({ type: 'ts', required });
const req = (c: ColSpec): ColSpec => ({ ...c, required: true });
const e = (values: readonly string[], required = true): ColSpec => ({ type: 'text', enum: values, required });

const FIN_READ: readonly Permission[] = ['payments.collect', 'payments.view_all', 'retailers.view_balance', 'reports.financial'];
const PURCHASE_READ: readonly Permission[] = ['purchases.manage', 'suppliers.manage', 'reports.financial'];

export const ENTITIES = {
  businesses: {
    table: 'businesses',
    kind: 'mutable',
    serverOnly: true,
    columns: {
      name: req(t()),
      category: t(),
      phone: t(),
      address: t(),
      currency: t({ default: 'INR' }),
      timezone: t({ default: 'Asia/Kolkata' }),
      tax_mode: e(['NONE', 'GST']),
      gstin: t(),
      business_code: req(t()),
      features: j(),
      settings: j(),
    },
    // Platform (provider) controls. Never synced to phones; only the platform admin changes them.
    serverColumns: {
      status: { type: 'text', enum: ['ACTIVE', 'LOCKED'], default: 'ACTIVE' },
      locked_at: { type: 'ts' },
      lock_reason: { type: 'text' },
      max_users: { type: 'int' },
      paid_until: { type: 'date' },
      platform_notes: { type: 'text' },
    },
  },
  roles: {
    table: 'roles',
    kind: 'mutable',
    serverOnly: true,
    columns: { code: t(), name: req(t()), is_system: b(), permissions: j() },
  },
  members: {
    table: 'business_memberships',
    kind: 'mutable',
    serverOnly: true,
    columns: {
      user_id: req(u()),
      display_name: req(t()),
      phone: t(),
      role_id: u('roles', true),
      status: e(['ACTIVE', 'DEACTIVATED']),
      extra_permissions: j(),
      revoked_permissions: j(),
    },
    serverColumns: { pin_hash: t() },
    unique: [['user_id']],
  },
  categories: {
    table: 'categories',
    kind: 'mutable',
    createPerm: ['products.manage'],
    updatePerm: ['products.manage'],
    columns: { name: req(t()), name_local: j(), parent_id: u('categories'), sort_order: i({ default: 0 }), is_active: b(true) },
  },
  products: {
    table: 'products',
    kind: 'mutable',
    createPerm: ['products.manage'],
    updatePerm: ['products.manage'],
    columns: {
      name: req(t()),
      name_local: j(),
      category_id: u('categories'),
      source: e(['IN_HOUSE', 'EXTERNAL', 'LOCAL_THIRD_PARTY']),
      kind: e(['FINISHED', 'RAW_MATERIAL', 'TRADED']),
      brand: t(),
      description: t(),
      image_url: t(),
      default_supplier_id: u('suppliers'),
      is_active: b(true),
    },
    indexes: [['category_id']],
  },
  product_variants: {
    table: 'product_variants',
    kind: 'mutable',
    createPerm: ['products.manage'],
    updatePerm: ['products.manage'],
    columns: {
      product_id: u('products', true),
      name: req(t()),
      sku: t(),
      base_unit: e(['g', 'ml', 'pcs']),
      pack_size_base: i(),
      price_unit: req(t()),
      purchase_price_paise: i({ default: 0 }),
      retail_price_paise: i({ default: 0 }),
      wholesale_price_paise: i({ default: 0 }),
      mrp_paise: i(),
      tax_rate_bp: i({ default: 0 }),
      min_stock_base: i({ default: 0 }),
      track_expiry: b(),
      is_active: b(true),
    },
    indexes: [['product_id']],
    unique: [['sku']],
  },
  unit_conversions: {
    table: 'unit_conversions',
    kind: 'mutable',
    createPerm: ['products.manage'],
    updatePerm: ['products.manage'],
    columns: { variant_id: u('product_variants', true), unit_code: req(t()), factor_to_base: req(i()) },
    unique: [['variant_id', 'unit_code']],
  },
  barcodes: {
    table: 'barcodes',
    kind: 'mutable',
    createPerm: ['products.manage'],
    updatePerm: ['products.manage'],
    columns: { variant_id: u('product_variants', true), code: req(t()) },
    unique: [['code']],
  },
  stock_locations: {
    table: 'stock_locations',
    kind: 'mutable',
    createPerm: ['settings.manage', 'delivery.plan'],
    updatePerm: ['settings.manage'],
    columns: {
      name: req(t()),
      type: e(['STORE', 'WAREHOUSE', 'VEHICLE', 'OTHER']),
      vehicle_number: t(),
      is_default: b(),
      is_active: b(true),
    },
  },
  stock_movements: {
    table: 'stock_movements',
    kind: 'append',
    createPerm: ['stock.adjust', 'retail.sell', 'purchases.manage', 'delivery.execute', 'delivery.plan', 'production.manage', 'products.manage'],
    columns: {
      variant_id: u('product_variants', true),
      location_id: u('stock_locations', true),
      qty_delta_base: req(i()),
      type: e(MOVEMENT_TYPES),
      ref_type: t(),
      ref_id: u(),
      transfer_id: u(),
      unit_cost_paise: i(),
      batch_no: t(),
      expiry_date: { type: 'date' },
      reverses_id: u('stock_movements'),
      note: t(),
      occurred_at: ts(true),
    },
    indexes: [['variant_id', 'location_id'], ['occurred_at'], ['ref_type', 'ref_id']],
    validate: (row) => {
      const q = row.qty_delta_base as number;
      if (!Number.isInteger(q) || q === 0) return 'Stock movement quantity must be a non-zero whole number';
      if (['DAMAGED', 'EXPIRED', 'ADJUSTMENT'].includes(row.type as string) && !(row.note as string | null)?.trim()) {
        return 'A reason is required for stock adjustments';
      }
      return null;
    },
  },
  areas: {
    table: 'areas',
    kind: 'mutable',
    createPerm: ['retailers.manage', 'settings.manage'],
    updatePerm: ['retailers.manage', 'settings.manage'],
    columns: {
      name: req(t()),
      name_local: j(),
      level: e(['DISTRICT', 'TALUKA', 'VILLAGE', 'ZONE']),
      parent_id: u('areas'),
      is_active: b(true),
    },
  },
  retailers: {
    table: 'retailers',
    kind: 'mutable',
    createPerm: ['retailers.manage', 'orders.create'],
    updatePerm: ['retailers.manage'],
    columns: {
      code: t(),
      shop_name: req(t()),
      owner_name: t(),
      phone: t(),
      address: t(),
      area_id: u('areas'),
      gps_lat: { type: 'real' },
      gps_lng: { type: 'real' },
      assigned_rep_user_id: u(),
      payment_terms_days: i(),
      credit_limit_paise: i(),
      opening_balance_paise: i({ default: 0 }),
      notes: t(),
      is_active: b(true),
    },
    indexes: [['area_id'], ['shop_name']],
  },
  suppliers: {
    table: 'suppliers',
    kind: 'mutable',
    createPerm: ['suppliers.manage', 'purchases.manage'],
    updatePerm: ['suppliers.manage'],
    readPerm: [...PURCHASE_READ, 'products.manage'],
    columns: {
      name: req(t()),
      phone: t(),
      address: t(),
      gstin: t(),
      supplier_type: t(),
      payment_terms_days: i(),
      opening_balance_paise: i({ default: 0 }),
      notes: t(),
      is_active: b(true),
    },
  },
  purchases: {
    table: 'purchases',
    kind: 'mutable',
    createPerm: ['purchases.manage'],
    updatePerm: ['purchases.manage'],
    readPerm: PURCHASE_READ,
    machine: 'purchases',
    columns: {
      number: req(t()),
      supplier_id: u('suppliers', true),
      invoice_no: t(),
      purchase_date: { type: 'date', required: true },
      status: e(PURCHASE_STATUSES),
      subtotal_paise: i({ default: 0 }),
      discount_paise: i({ default: 0 }),
      tax_paise: i({ default: 0 }),
      charges_paise: i({ default: 0 }),
      total_paise: i({ default: 0 }),
      receiving_location_id: u('stock_locations'),
      notes: t(),
    },
    indexes: [['supplier_id'], ['purchase_date']],
  },
  purchase_items: {
    table: 'purchase_items',
    kind: 'mutable',
    createPerm: ['purchases.manage'],
    updatePerm: ['purchases.manage'],
    readPerm: PURCHASE_READ,
    columns: {
      purchase_id: u('purchases', true),
      variant_id: u('product_variants', true),
      qty_base: req(i()),
      received_qty_base: i({ default: 0 }),
      rate_paise: req(i()),
      rate_unit: req(t()),
      discount_paise: i({ default: 0 }),
      tax_rate_bp: i({ default: 0 }),
      line_total_paise: req(i()),
    },
    indexes: [['purchase_id']],
  },
  purchase_receipts: {
    table: 'purchase_receipts',
    kind: 'append',
    createPerm: ['purchases.manage'],
    readPerm: PURCHASE_READ,
    columns: { purchase_id: u('purchases', true), received_at: ts(true), note: t() },
  },
  retail_sales: {
    table: 'retail_sales',
    kind: 'append',
    createPerm: ['retail.sell', 'retail.bill'],
    columns: {
      number: req(t()),
      mode: e(['STOCK_OUT', 'BILL']),
      customer_name: t(),
      customer_phone: t(),
      total_paise: i({ default: 0 }),
      payment_mode: t(),
      location_id: u('stock_locations', true),
      sold_at: ts(true),
      reverses_id: u('retail_sales'),
      note: t(),
    },
    indexes: [['sold_at']],
  },
  retail_sale_items: {
    table: 'retail_sale_items',
    kind: 'append',
    createPerm: ['retail.sell', 'retail.bill'],
    columns: {
      sale_id: u('retail_sales', true),
      variant_id: u('product_variants', true),
      qty_base: req(i()),
      entered_unit: t(),
      rate_paise: i({ default: 0 }),
      line_total_paise: i({ default: 0 }),
    },
    indexes: [['sale_id'], ['variant_id']],
  },
  sales_orders: {
    table: 'sales_orders',
    kind: 'mutable',
    // delivery.execute: drivers create backorders for undelivered remainders.
    createPerm: ['orders.create', 'delivery.execute'],
    updatePerm: ['orders.edit', 'orders.confirm', 'orders.cancel', 'delivery.plan', 'delivery.execute'],
    machine: 'sales_orders',
    columns: {
      number: req(t()),
      retailer_id: u('retailers', true),
      area_id: u('areas'),
      rep_user_id: u(),
      status: e(ORDER_STATUSES),
      order_date: ts(true),
      parent_order_id: u('sales_orders'),
      trip_id: u('delivery_trips'),
      subtotal_paise: i({ default: 0 }),
      discount_paise: i({ default: 0 }),
      total_paise: i({ default: 0 }),
      notes: t(),
      cancel_reason: t(),
    },
    indexes: [['status'], ['retailer_id'], ['area_id', 'status'], ['trip_id']],
    validate: (next, prev, perms) => {
      if (prev && prev.status !== next.status) {
        if (next.status === 'CANCELLED' && !perms.has('orders.cancel') && !perms.has('delivery.execute')) {
          return 'You do not have permission to cancel orders';
        }
        if (next.status === 'CONFIRMED' && !perms.has('orders.confirm')) return 'You do not have permission to confirm orders';
      }
      if (next.status === 'CANCELLED' && prev?.status !== 'CANCELLED' && !(next.cancel_reason as string | null)?.trim()) {
        return 'A reason is required to cancel an order';
      }
      return null;
    },
  },
  sales_order_items: {
    table: 'sales_order_items',
    kind: 'mutable',
    createPerm: ['orders.create', 'orders.edit', 'delivery.execute'],
    updatePerm: ['orders.edit'],
    columns: {
      order_id: u('sales_orders', true),
      variant_id: u('product_variants', true),
      qty_base: req(i()),
      rate_paise: req(i()),
      rate_unit: req(t()),
      discount_paise: i({ default: 0 }),
      line_total_paise: req(i()),
      is_removed: b(),
    },
    indexes: [['order_id'], ['variant_id']],
  },
  order_events: {
    table: 'order_events',
    kind: 'append',
    createPerm: ['orders.create', 'orders.edit', 'orders.confirm', 'orders.cancel', 'delivery.plan', 'delivery.execute'],
    columns: {
      order_id: u('sales_orders', true),
      action: req(t()),
      from_status: t(),
      to_status: t(),
      payload: j(),
      reason: t(),
    },
    indexes: [['order_id']],
  },
  delivery_trips: {
    table: 'delivery_trips',
    kind: 'mutable',
    createPerm: ['delivery.plan'],
    updatePerm: ['delivery.plan', 'delivery.execute'],
    machine: 'delivery_trips',
    columns: {
      number: req(t()),
      trip_date: { type: 'date', required: true },
      area_ids: j(),
      vehicle_location_id: u('stock_locations', true),
      driver_user_id: u(),
      status: e(TRIP_STATUSES),
      shortages_acknowledged_at: ts(),
      started_at: ts(),
      closed_at: ts(),
      notes: t(),
    },
    indexes: [['trip_date'], ['status']],
  },
  trip_loading: {
    table: 'trip_loading',
    kind: 'mutable',
    createPerm: ['delivery.plan', 'delivery.execute'],
    updatePerm: ['delivery.plan', 'delivery.execute'],
    columns: {
      trip_id: u('delivery_trips', true),
      variant_id: u('product_variants', true),
      required_qty_base: req(i()),
      loaded_qty_base: i({ default: 0 }),
      returned_qty_base: i({ default: 0 }),
      is_unavailable: b(),
    },
    indexes: [['trip_id']],
    unique: [['trip_id', 'variant_id']],
  },
  delivery_bills: {
    table: 'delivery_bills',
    kind: 'mutable',
    createPerm: ['delivery.plan', 'delivery.execute'],
    updatePerm: ['delivery.execute', 'delivery.plan'],
    machine: 'delivery_bills',
    frozenWhen: 'finalized_at',
    columns: {
      number: req(t()),
      trip_id: u('delivery_trips', true),
      order_id: u('sales_orders', true),
      retailer_id: u('retailers', true),
      status: e(BILL_STATUSES),
      gross_paise: i({ default: 0 }),
      discount_paise: i({ default: 0 }),
      delivered_total_paise: i({ default: 0 }),
      signature_url: t(),
      note: t(),
      finalized_at: ts(),
    },
    indexes: [['trip_id'], ['order_id']],
  },
  delivery_items: {
    table: 'delivery_items',
    kind: 'append',
    createPerm: ['delivery.execute'],
    columns: {
      bill_id: u('delivery_bills', true),
      order_item_id: u('sales_order_items', true),
      variant_id: u('product_variants', true),
      ordered_qty_base: req(i()),
      delivered_qty_base: req(i()),
      outcome: e(DELIVERY_OUTCOMES),
      remainder_action: e(['BACKORDER', 'CANCEL'], false),
      original_rate_paise: req(i()),
      final_rate_paise: req(i()),
      rate_unit: req(t()),
      line_total_paise: req(i()),
      reason: t(),
    },
    indexes: [['bill_id']],
    validate: (row, _prev, perms) => {
      if (row.final_rate_paise !== row.original_rate_paise && !perms.has('delivery.rate_change')) {
        return 'You do not have permission to change rates';
      }
      if ((row.delivered_qty_base as number) > (row.ordered_qty_base as number)) return 'Delivered more than ordered';
      return null;
    },
  },
  rate_changes: {
    table: 'rate_changes',
    kind: 'append',
    createPerm: ['delivery.rate_change', 'orders.edit'],
    columns: {
      delivery_item_id: u(),
      order_item_id: u(),
      old_rate_paise: req(i()),
      new_rate_paise: req(i()),
      reason: req(t()),
    },
  },
  payments: {
    table: 'payments',
    kind: 'append',
    createPerm: ['payments.collect', 'purchases.manage'],
    readPerm: FIN_READ,
    columns: {
      number: req(t()),
      party_type: e(['RETAILER', 'SUPPLIER']),
      party_id: req(u()),
      direction: e(['IN', 'OUT']),
      amount_paise: req(i()),
      mode: e(['CASH', 'UPI', 'BANK', 'CHEQUE', 'OTHER']),
      reference_no: t(),
      paid_at: ts(true),
      trip_id: u('delivery_trips'),
      bill_id: u('delivery_bills'),
      purchase_id: u('purchases'),
      reverses_id: u('payments'),
      note: t(),
    },
    indexes: [['party_type', 'party_id'], ['paid_at'], ['trip_id']],
    validate: (row) => ((row.amount_paise as number) > 0 ? null : 'Payment amount must be more than zero'),
  },
  ledger_entries: {
    table: 'ledger_entries',
    kind: 'append',
    createPerm: ['payments.collect', 'delivery.execute', 'purchases.manage', 'retailers.manage', 'suppliers.manage', 'retail.bill'],
    readPerm: FIN_READ,
    columns: {
      party_type: e(['RETAILER', 'SUPPLIER']),
      party_id: req(u()),
      debit_paise: i({ default: 0 }),
      credit_paise: i({ default: 0 }),
      source_type: e(['OPENING', 'DELIVERY_BILL', 'RETAIL_BILL', 'PURCHASE', 'PAYMENT', 'REVERSAL', 'ADJUSTMENT']),
      source_id: u(),
      occurred_at: ts(true),
      narration: t(),
    },
    indexes: [['party_type', 'party_id', 'occurred_at']],
  },
  bom_recipes: {
    table: 'bom_recipes',
    kind: 'mutable',
    createPerm: ['production.manage'],
    updatePerm: ['production.manage'],
    readPerm: ['production.manage'],
    columns: { name: req(t()), output_variant_id: u('product_variants', true), output_qty_base: req(i()), is_active: b(true) },
  },
  bom_lines: {
    table: 'bom_lines',
    kind: 'mutable',
    createPerm: ['production.manage'],
    updatePerm: ['production.manage'],
    readPerm: ['production.manage'],
    columns: { recipe_id: u('bom_recipes', true), input_variant_id: u('product_variants', true), qty_base: req(i()) },
  },
  production_batches: {
    table: 'production_batches',
    kind: 'append',
    createPerm: ['production.manage'],
    readPerm: ['production.manage', 'reports.financial'],
    columns: {
      number: req(t()),
      recipe_id: u('bom_recipes'),
      output_variant_id: u('product_variants', true),
      planned_output_base: i(),
      actual_output_base: req(i()),
      wastage_base: i({ default: 0 }),
      batch_no: t(),
      produced_at: ts(true),
      cost_paise: i(),
      note: t(),
    },
  },
  production_inputs: {
    table: 'production_inputs',
    kind: 'append',
    createPerm: ['production.manage'],
    readPerm: ['production.manage', 'reports.financial'],
    columns: { batch_id: u('production_batches', true), variant_id: u('product_variants', true), qty_base: req(i()) },
  },
  audit_log: {
    table: 'audit_log',
    kind: 'append',
    // Any member may write audit rows about their own actions.
    createPerm: [],
    readPerm: ['audit.view'],
    columns: { action: req(t()), entity: t(), entity_id: u(), before: j(), after: j(), reason: t() },
    indexes: [['entity', 'entity_id'], ['created_at']],
  },
  sync_conflicts: {
    table: 'sync_conflicts',
    kind: 'mutable',
    serverOnly: true,
    readPerm: ['conflicts.resolve'],
    columns: {
      entity: req(t()),
      entity_id: req(u()),
      field: req(t()),
      server_value: j(),
      client_value: j(),
      client_op_id: u(),
      client_user_id: u(),
      status: e(['OPEN', 'RESOLVED']),
      resolution: t(),
      resolved_by: u(),
      resolved_at: ts(),
    },
  },
} as const satisfies Record<string, EntityDef>;

export type EntityName = keyof typeof ENTITIES;
export const ENTITY_NAMES = Object.keys(ENTITIES) as EntityName[];

export function entityDef(name: string): EntityDef {
  const def = (ENTITIES as Record<string, EntityDef>)[name];
  if (!def) throw new Error(`Unknown entity "${name}"`);
  return def;
}

/** Metadata columns every tenant table has, in addition to its own columns. */
export const META_COLUMNS: Record<string, ColSpec> = {
  id: { type: 'uuid', required: true },
  business_id: { type: 'uuid', required: true },
  created_at: { type: 'ts', required: true },
  created_by: { type: 'uuid' },
  device_id: { type: 'uuid' },
};

export const MUTABLE_META_COLUMNS: Record<string, ColSpec> = {
  version: { type: 'int', required: true, default: 0 },
  field_meta: { type: 'json' },
  updated_at: { type: 'ts' },
  updated_by: { type: 'uuid' },
};

/** All synced column specs for an entity (meta + own), in a stable order. */
export function allColumns(def: EntityDef): Record<string, ColSpec> {
  return {
    ...META_COLUMNS,
    ...(def.kind === 'mutable' ? MUTABLE_META_COLUMNS : {}),
    ...def.columns,
  };
}

/** Fields a client may write in an op payload (never meta, never server-only columns). */
export function writableFields(def: EntityDef): string[] {
  return Object.keys(def.columns);
}

/** Normalise a value to its wire form (JSON-safe) according to the column type. */
export function toWire(spec: ColSpec, v: unknown): unknown {
  if (v === undefined || v === null) return null;
  switch (spec.type) {
    case 'int':
      return typeof v === 'bigint' ? Number(v) : typeof v === 'string' ? Number(v) : v;
    case 'real':
      return Number(v);
    case 'bool':
      return v === true || v === 1 || v === 't' || v === 'true';
    case 'ts':
      return v instanceof Date ? v.toISOString() : String(v);
    case 'date':
      return v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);
    case 'json':
      // Postgres drivers already return parsed JSON. A string here is a JSON string value, not encoded JSON.
      return v;
    default:
      return String(v);
  }
}

export function rowToWire(def: EntityDef, row: Row): Row {
  const cols = allColumns(def);
  const out: Row = {};
  for (const [k, spec] of Object.entries(cols)) {
    if (k in row) out[k] = toWire(spec, row[k]);
  }
  return out;
}

/** Validate a payload against column specs. Returns the first problem, or null. */
export function checkColumns(def: EntityDef, row: Row, isInsert: boolean): string | null {
  for (const [k, spec] of Object.entries(def.columns)) {
    const v = row[k];
    const present = v !== undefined && v !== null && v !== '';
    if (isInsert && spec.required && !present && spec.default === undefined) return `${def.table}.${k} is required`;
    if (present && spec.enum && !spec.enum.includes(v as string)) return `${def.table}.${k} has invalid value "${String(v)}"`;
    if (present && spec.type === 'int' && !Number.isInteger(Number(v))) return `${def.table}.${k} must be a whole number`;
  }
  return null;
}
