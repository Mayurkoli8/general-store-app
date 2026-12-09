import {
  ORDER_RESERVING,
  stockLevel,
  summarizeMovements,
  type BaseUnit,
  type StockLevel,
  type StockSummary,
} from '@mm/core';
import type { LocalStore } from '../store';
import { ValidationError } from '../store';
import { defaultStoreId } from './stock';

export interface VariantInput {
  name: string;
  sku?: string;
  packSizeBase?: number | null;
  /** Unit prices are quoted in (kg, l, pcs…). */
  priceUnit: string;
  retailPricePaise?: number;
  wholesalePricePaise?: number;
  purchasePricePaise?: number;
  minStockBase?: number;
  barcode?: string;
  openingStockBase?: number;
}

export interface ProductInput {
  name: string;
  nameLocal?: Record<string, string>;
  categoryId?: string | null;
  source: 'IN_HOUSE' | 'EXTERNAL' | 'LOCAL_THIRD_PARTY';
  kind?: 'FINISHED' | 'RAW_MATERIAL' | 'TRADED';
  brand?: string;
  description?: string;
  baseUnit: BaseUnit;
  variants: VariantInput[];
}

export async function createCategory(store: LocalStore, name: string, nameLocal?: Record<string, string>) {
  return store.write((w) => w.create('categories', { name, name_local: nameLocal ?? null }));
}

export async function listCategories(store: LocalStore) {
  return store.db.all<{ id: string; name: string; name_local: string | null }>(
    'SELECT id, name, name_local FROM categories WHERE is_active = 1 ORDER BY sort_order, name',
  );
}

export async function createProduct(store: LocalStore, input: ProductInput): Promise<{ productId: string; variantIds: string[] }> {
  if (!input.name.trim()) throw new ValidationError('Product name is required');
  if (input.variants.length === 0) throw new ValidationError('Add at least one size or variant');
  const storeId = input.variants.some((v) => v.openingStockBase) ? await defaultStoreId(store) : null;
  return store.write(async (w) => {
    const productId = await w.create('products', {
      name: input.name.trim(),
      name_local: input.nameLocal ?? null,
      category_id: input.categoryId ?? null,
      source: input.source,
      kind: input.kind ?? (input.source === 'IN_HOUSE' ? 'FINISHED' : 'TRADED'),
      brand: input.brand ?? null,
      description: input.description ?? null,
    });
    const variantIds: string[] = [];
    for (const v of input.variants) {
      const variantId = await w.create('product_variants', {
        product_id: productId,
        name: v.name,
        sku: v.sku || null,
        base_unit: input.baseUnit,
        pack_size_base: v.packSizeBase ?? null,
        price_unit: v.priceUnit,
        retail_price_paise: v.retailPricePaise ?? 0,
        wholesale_price_paise: v.wholesalePricePaise ?? 0,
        purchase_price_paise: v.purchasePricePaise ?? 0,
        min_stock_base: v.minStockBase ?? 0,
      });
      variantIds.push(variantId);
      if (v.barcode) await w.create('barcodes', { variant_id: variantId, code: v.barcode });
      if (v.openingStockBase) {
        await w.insert('stock_movements', {
          variant_id: variantId,
          location_id: storeId,
          qty_delta_base: v.openingStockBase,
          type: 'OPENING_STOCK',
          ref_type: 'product',
          ref_id: productId,
          unit_cost_paise: v.purchasePricePaise ?? null,
          occurred_at: w.nowIso(),
        });
      }
    }
    await w.audit('product.create', 'products', productId, { after: { name: input.name, variants: input.variants.length } });
    return { productId, variantIds };
  });
}

export async function updateVariantPrices(
  store: LocalStore,
  variantId: string,
  prices: { retailPricePaise?: number; wholesalePricePaise?: number; purchasePricePaise?: number; minStockBase?: number },
) {
  return store.write(async (w) => {
    const before = await store.getRow('product_variants', variantId);
    const after = await w.update('product_variants', variantId, {
      ...(prices.retailPricePaise != null && { retail_price_paise: prices.retailPricePaise }),
      ...(prices.wholesalePricePaise != null && { wholesale_price_paise: prices.wholesalePricePaise }),
      ...(prices.purchasePricePaise != null && { purchase_price_paise: prices.purchasePricePaise }),
      ...(prices.minStockBase != null && { min_stock_base: prices.minStockBase }),
    });
    await w.audit('product.price_change', 'product_variants', variantId, { before, after });
  });
}

export interface StockRow {
  variant_id: string;
  product_id: string;
  product_name: string;
  name_local: Record<string, string> | null;
  variant_name: string;
  base_unit: BaseUnit;
  price_unit: string;
  sku: string | null;
  category_id: string | null;
  source: string;
  retail_price_paise: number;
  wholesale_price_paise: number;
  purchase_price_paise: number;
  min_stock_base: number;
  on_hand: number;
  reserved: number;
  available: number;
  level: StockLevel;
}

const RESERVING_SQL = ORDER_RESERVING.map((s) => `'${s}'`).join(',');

/**
 * Store stock with reservations. Reserved = open order qty not yet loaded on a vehicle
 * (orders without a trip, or on a trip that is still PLANNED).
 */
export async function listStock(
  store: LocalStore,
  opts: { search?: string; filter?: 'ALL' | 'LOW' | 'OUT' | 'NEGATIVE'; categoryId?: string; variantIds?: string[] } = {},
): Promise<StockRow[]> {
  const storeId = await defaultStoreId(store);
  const where: string[] = ['v.is_active = 1', 'p.is_active = 1'];
  const params: (string | number)[] = [storeId];
  if (opts.search?.trim()) {
    const q = `%${opts.search.trim().toLowerCase()}%`;
    where.push(
      `(lower(p.name) LIKE ? OR lower(COALESCE(p.name_local,'')) LIKE ? OR lower(COALESCE(v.sku,'')) LIKE ? OR lower(v.name) LIKE ?
        OR EXISTS (SELECT 1 FROM barcodes b WHERE b.variant_id = v.id AND b.code = ?))`,
    );
    params.push(q, q, q, q, opts.search.trim());
  }
  if (opts.categoryId) {
    where.push('p.category_id = ?');
    params.push(opts.categoryId);
  }
  if (opts.variantIds?.length) {
    where.push(`v.id IN (${opts.variantIds.map(() => '?').join(',')})`);
    params.push(...opts.variantIds);
  }
  const rows = await store.db.all<Omit<StockRow, 'available' | 'level' | 'name_local'> & { name_local: string | null }>(
    `SELECT v.id AS variant_id, p.id AS product_id, p.name AS product_name, p.name_local, v.name AS variant_name,
            v.base_unit, v.price_unit, v.sku, p.category_id, p.source, v.retail_price_paise, v.wholesale_price_paise,
            v.purchase_price_paise, v.min_stock_base,
            COALESCE((SELECT SUM(m.qty_delta_base) FROM stock_movements m WHERE m.variant_id = v.id AND m.location_id = ?), 0) AS on_hand,
            COALESCE((SELECT SUM(i.qty_base) FROM sales_order_items i
                        JOIN sales_orders o ON o.id = i.order_id
                        LEFT JOIN delivery_trips t ON t.id = o.trip_id
                       WHERE i.variant_id = v.id AND i.is_removed = 0
                         AND o.status IN (${RESERVING_SQL})
                         AND (o.trip_id IS NULL OR t.status = 'PLANNED')), 0) AS reserved
       FROM product_variants v JOIN products p ON p.id = v.product_id
      WHERE ${where.join(' AND ')}
      ORDER BY p.name, v.name`,
    params,
  );
  const out = rows.map((r) => {
    const available = r.on_hand - r.reserved;
    return {
      ...r,
      name_local: r.name_local ? JSON.parse(r.name_local) : null,
      available,
      level: stockLevel(available, r.min_stock_base),
    };
  });
  if (!opts.filter || opts.filter === 'ALL') return out;
  return out.filter((r) => r.level === opts.filter);
}

export async function findVariantByBarcode(store: LocalStore, code: string): Promise<StockRow | undefined> {
  const r = await store.db.get<{ variant_id: string }>('SELECT variant_id FROM barcodes WHERE code = ?', [code]);
  if (!r) return undefined;
  return (await listStock(store, { variantIds: [r.variant_id] }))[0];
}

export async function assignBarcode(store: LocalStore, variantId: string, code: string) {
  const existing = await store.db.get('SELECT 1 FROM barcodes WHERE code = ?', [code]);
  if (existing) throw new ValidationError('This barcode is already assigned to another product');
  return store.write((w) => w.create('barcodes', { variant_id: variantId, code }));
}

export async function stockByLocation(store: LocalStore, variantId: string) {
  return store.db.all<{ location_id: string; name: string; type: string; qty: number }>(
    `SELECT l.id AS location_id, l.name, l.type, COALESCE(SUM(m.qty_delta_base), 0) AS qty
       FROM stock_locations l LEFT JOIN stock_movements m ON m.location_id = l.id AND m.variant_id = ?
      WHERE l.is_active = 1
      GROUP BY l.id, l.name, l.type
      HAVING qty <> 0 OR l.type = 'STORE'
      ORDER BY l.type = 'STORE' DESC, l.name`,
    [variantId],
  );
}

export interface MovementHistoryRow {
  id: string;
  type: string;
  qty_delta_base: number;
  location_name: string;
  occurred_at: string;
  note: string | null;
  ref_type: string | null;
  created_by_name: string | null;
  before: number;
  after: number;
}

/** Product history (PRD §7.4): every change, who made it, why, and before → after totals. */
export async function movementHistory(store: LocalStore, variantId: string): Promise<{ summary: StockSummary; rows: MovementHistoryRow[] }> {
  const rows = await store.db.all<Omit<MovementHistoryRow, 'before' | 'after'> & { variant_id: string; location_id: string }>(
    `SELECT m.id, m.type, m.qty_delta_base, m.variant_id, m.location_id, l.name AS location_name, m.occurred_at, m.note, m.ref_type,
            mem.display_name AS created_by_name
       FROM stock_movements m
       JOIN stock_locations l ON l.id = m.location_id
       LEFT JOIN business_memberships mem ON mem.user_id = m.created_by
      WHERE m.variant_id = ?
      ORDER BY m.occurred_at, m.id`,
    [variantId],
  );
  // Transfers between our own locations don't change the business total, so they're excluded from the summary.
  const summary = summarizeMovements(rows.filter((r) => r.type !== 'TRANSFER_IN' && r.type !== 'TRANSFER_OUT'));
  let running = 0;
  const withBalance = rows.map((r) => {
    const before = running;
    running += r.qty_delta_base;
    return { ...r, before, after: running };
  });
  return { summary, rows: withBalance.reverse() };
}

/** Most sold products in the last 30 days, for the quick stock-out chips. */
export async function frequentVariants(store: LocalStore, limit = 12): Promise<string[]> {
  const since = new Date(store.now().getTime() - 30 * 86400_000).toISOString();
  const rows = await store.db.all<{ variant_id: string }>(
    `SELECT i.variant_id, COUNT(*) AS n FROM retail_sale_items i JOIN retail_sales s ON s.id = i.sale_id
      WHERE s.sold_at >= ? GROUP BY i.variant_id ORDER BY n DESC LIMIT ?`,
    [since, limit],
  );
  return rows.map((r) => r.variant_id);
}
