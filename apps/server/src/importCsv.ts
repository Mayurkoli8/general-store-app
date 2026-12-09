/**
 * CSV import for onboarding a client (products with opening stock, retailers with villages and
 * opening balances). Run by the platform admin. Everything for one file is one transaction:
 * if any row is invalid, nothing is imported and the errors are listed by row number.
 */
import { ENTITIES, ledgerSides, toBase, uuidv7, type BaseUnit, type EntityDef, type Row } from '@mm/core';
import type { Db } from './db/db';
import { feed, insertRow } from './sync';
import { PlatformError } from './platform';

/** Minimal RFC 4180 parser (quotes, escaped quotes, commas and newlines inside quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let q = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') (field += '"'), i++;
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') row.push(field), (field = '');
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((f) => f.trim() !== '')) rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== '')) rows.push(row);
  return rows;
}

function records(text: string): Record<string, string>[] {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new PlatformError(400, 'The file has no data rows');
  const head = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}

export const PRODUCT_TEMPLATE =
  'name,name_mr,category,source,unit,variant,retail_price,wholesale_price,purchase_price,min_stock,opening_stock,barcode,sku\n' +
  'Garam Masala,गरम मसाला,Masala,IN_HOUSE,kg,Loose,400,180,120,5,20,,GM-L\n' +
  'Garam Masala,गरम मसाला,Masala,IN_HOUSE,pcs,100 g packet,45,38,25,20,100,8901234567890,GM-100\n' +
  'Almonds,बदाम,Dry fruits,EXTERNAL,kg,Loose,900,800,700,2,10,,BADAM\n';

export const RETAILER_TEMPLATE =
  'shop_name,owner_name,phone,village,address,opening_balance,code\n' +
  'Shree Kirana,Ramesh Patil,9800000000,Savda,Main road,2000,R001\n';

const UNIT_MAP: Record<string, { base: BaseUnit; price: string }> = {
  kg: { base: 'g', price: 'kg' },
  g: { base: 'g', price: 'kg' },
  l: { base: 'ml', price: 'l' },
  litre: { base: 'ml', price: 'l' },
  liter: { base: 'ml', price: 'l' },
  ml: { base: 'ml', price: 'l' },
  pcs: { base: 'pcs', price: 'pcs' },
  pc: { base: 'pcs', price: 'pcs' },
  packet: { base: 'pcs', price: 'pcs' },
  box: { base: 'pcs', price: 'pcs' },
};
const SOURCES: Record<string, string> = { in_house: 'IN_HOUSE', inhouse: 'IN_HOUSE', external: 'EXTERNAL', brand: 'EXTERNAL', local: 'LOCAL_THIRD_PARTY', local_third_party: 'LOCAL_THIRD_PARTY' };

// Optional columns may be absent from the file entirely, so undefined counts as empty.
const money = (v: string | undefined) => (!v ? 0 : Math.round(Number(v.replace(/[,₹\s]/g, '')) * 100));
const num = (v: string | undefined) => (!v ? 0 : Number(v.replace(/[,\s]/g, '')));

async function put(q: Db, businessId: string, entity: keyof typeof ENTITIES, row: Row): Promise<string> {
  const def = ENTITIES[entity] as EntityDef;
  const id = uuidv7();
  const now = new Date().toISOString();
  const base: Row = { id, business_id: businessId, created_at: now };
  if (def.kind === 'mutable') Object.assign(base, { version: 1, field_meta: {}, updated_at: now });
  await insertRow(q, def, { ...row, ...base });
  await feed(q, businessId, entity, id);
  return id;
}

export async function importCsv(db: Db, businessId: string, kind: 'products' | 'retailers', text: string) {
  const recs = records(text);
  const errors: string[] = [];
  return db.tx(async (q) => {
    const exists = await q.query('SELECT 1 FROM businesses WHERE id = $1', [businessId]);
    if (!exists.length) throw new PlatformError(404, 'Business not found');
    let created = 0;

    if (kind === 'products') {
      const store = (await q.query<{ id: string }>(`SELECT id FROM stock_locations WHERE business_id = $1 AND type = 'STORE' ORDER BY is_default DESC LIMIT 1`, [businessId]))[0];
      const cats = new Map((await q.query<{ id: string; name: string }>('SELECT id, name FROM categories WHERE business_id = $1', [businessId])).map((c) => [c.name.toLowerCase(), c.id]));
      const products = new Map<string, { id: string; unit: string }>();
      for (const [i, r] of recs.entries()) {
        const line = i + 2;
        if (!r.name) {
          errors.push(`Row ${line}: name is missing`);
          continue;
        }
        const unit = UNIT_MAP[(r.unit || 'kg').toLowerCase()];
        if (!unit) {
          errors.push(`Row ${line}: unknown unit "${r.unit}" (use kg, l or pcs)`);
          continue;
        }
        const source = SOURCES[(r.source || 'external').toLowerCase().replace(/[\s-]/g, '_')] ?? (['IN_HOUSE', 'EXTERNAL', 'LOCAL_THIRD_PARTY'].includes(r.source) ? r.source : null);
        if (!source) {
          errors.push(`Row ${line}: source must be IN_HOUSE, EXTERNAL or LOCAL`);
          continue;
        }
        for (const [k, v] of Object.entries({ retail_price: r.retail_price, wholesale_price: r.wholesale_price, purchase_price: r.purchase_price, min_stock: r.min_stock, opening_stock: r.opening_stock })) {
          if (v && !Number.isFinite(Number(v.replace(/[,₹\s]/g, '')))) errors.push(`Row ${line}: ${k} "${v}" is not a number`);
        }
        if (errors.length) continue;
        let categoryId: string | null = null;
        if (r.category) {
          categoryId = cats.get(r.category.toLowerCase()) ?? null;
          if (!categoryId) {
            categoryId = await put(q, businessId, 'categories', { name: r.category, is_active: true, sort_order: 0 });
            cats.set(r.category.toLowerCase(), categoryId);
          }
        }
        const key = r.name.toLowerCase();
        let product = products.get(key);
        if (!product) {
          const id = await put(q, businessId, 'products', {
            name: r.name,
            name_local: r.name_mr ? { mr: r.name_mr } : null,
            category_id: categoryId,
            source,
            kind: source === 'IN_HOUSE' ? 'FINISHED' : 'TRADED',
            is_active: true,
          });
          product = { id, unit: unit.base };
          products.set(key, product);
          created++;
        }
        const variantId = await put(q, businessId, 'product_variants', {
          product_id: product.id,
          name: r.variant || 'Loose',
          sku: r.sku || null,
          base_unit: unit.base,
          price_unit: unit.price,
          retail_price_paise: money(r.retail_price),
          wholesale_price_paise: money(r.wholesale_price),
          purchase_price_paise: money(r.purchase_price),
          tax_rate_bp: 0,
          min_stock_base: toBase(num(r.min_stock), unit.price, unit.base),
          track_expiry: false,
          is_active: true,
        });
        if (r.barcode) await put(q, businessId, 'barcodes', { variant_id: variantId, code: r.barcode });
        const opening = toBase(num(r.opening_stock), unit.price, unit.base);
        if (opening > 0 && store) {
          await put(q, businessId, 'stock_movements', {
            variant_id: variantId,
            location_id: store.id,
            qty_delta_base: opening,
            type: 'OPENING_STOCK',
            ref_type: 'import',
            unit_cost_paise: money(r.purchase_price) || null,
            occurred_at: new Date().toISOString(),
            note: 'Imported opening stock',
          });
        }
      }
    } else {
      const areas = new Map((await q.query<{ id: string; name: string }>('SELECT id, name FROM areas WHERE business_id = $1', [businessId])).map((a) => [a.name.toLowerCase(), a.id]));
      for (const [i, r] of recs.entries()) {
        const line = i + 2;
        if (!r.shop_name) {
          errors.push(`Row ${line}: shop_name is missing`);
          continue;
        }
        if (r.opening_balance && !Number.isFinite(Number(r.opening_balance.replace(/[,₹\s]/g, '')))) {
          errors.push(`Row ${line}: opening_balance "${r.opening_balance}" is not a number`);
          continue;
        }
        if (errors.length) continue;
        let areaId: string | null = null;
        if (r.village) {
          areaId = areas.get(r.village.toLowerCase()) ?? null;
          if (!areaId) {
            areaId = await put(q, businessId, 'areas', { name: r.village, level: 'VILLAGE', is_active: true });
            areas.set(r.village.toLowerCase(), areaId);
          }
        }
        const opening = money(r.opening_balance);
        const id = await put(q, businessId, 'retailers', {
          shop_name: r.shop_name,
          owner_name: r.owner_name || null,
          phone: r.phone || null,
          address: r.address || null,
          area_id: areaId,
          code: r.code || null,
          opening_balance_paise: opening,
          is_active: true,
        });
        if (opening > 0) {
          await put(q, businessId, 'ledger_entries', {
            party_type: 'RETAILER',
            party_id: id,
            ...ledgerSides('OPENING', opening),
            source_type: 'OPENING',
            source_id: id,
            occurred_at: new Date().toISOString(),
            narration: 'Opening balance',
          });
        }
        created++;
      }
    }
    if (errors.length) throw new PlatformError(400, `Nothing was imported. Fix these rows and try again:\n${errors.slice(0, 20).join('\n')}${errors.length > 20 ? `\n…and ${errors.length - 20} more` : ''}`);
    return { created, rows: recs.length };
  });
}
