import { lineTotal, type BaseUnit } from '@mm/core';
import type { LocalStore } from '../store';
import { ValidationError } from '../store';
import { addMovement, defaultStoreId } from './stock';

/** Bill of materials (PRD §15.2): what goes into making `outputQtyBase` of a finished product. */
export async function createRecipe(
  store: LocalStore,
  r: { name: string; outputVariantId: string; outputQtyBase: number; lines: { inputVariantId: string; qtyBase: number }[] },
): Promise<string> {
  if (!r.name.trim()) throw new ValidationError('Recipe name is required');
  if (!(r.outputQtyBase > 0)) throw new ValidationError('Output quantity must be more than zero');
  if (r.lines.length === 0) throw new ValidationError('Add at least one ingredient');
  if (r.lines.some((l) => l.inputVariantId === r.outputVariantId)) throw new ValidationError('A product cannot be its own ingredient');
  return store.write(async (w) => {
    const id = await w.create('bom_recipes', { name: r.name.trim(), output_variant_id: r.outputVariantId, output_qty_base: r.outputQtyBase });
    for (const l of r.lines) {
      if (!(l.qtyBase > 0)) throw new ValidationError('Ingredient quantity must be more than zero');
      await w.create('bom_lines', { recipe_id: id, input_variant_id: l.inputVariantId, qty_base: l.qtyBase });
    }
    return id;
  });
}

export interface RecipeRow {
  id: string;
  name: string;
  output_variant_id: string;
  output_name: string;
  output_unit: BaseUnit;
  output_qty_base: number;
  lines: { input_variant_id: string; name: string; base_unit: BaseUnit; qty_base: number }[];
}

export async function listRecipes(store: LocalStore): Promise<RecipeRow[]> {
  const recipes = await store.db.all<Omit<RecipeRow, 'lines'>>(
    `SELECT r.id, r.name, r.output_variant_id, p.name AS output_name, v.base_unit AS output_unit, r.output_qty_base
       FROM bom_recipes r JOIN product_variants v ON v.id = r.output_variant_id JOIN products p ON p.id = v.product_id
      WHERE r.is_active = 1 ORDER BY r.name`,
  );
  const out: RecipeRow[] = [];
  for (const r of recipes) {
    const lines = await store.db.all<RecipeRow['lines'][number]>(
      `SELECT l.input_variant_id, p.name, v.base_unit, l.qty_base
         FROM bom_lines l JOIN product_variants v ON v.id = l.input_variant_id JOIN products p ON p.id = v.product_id
        WHERE l.recipe_id = ? ORDER BY p.name`,
      [r.id],
    );
    out.push({ ...r, lines });
  }
  return out;
}

/** Ingredients needed for a planned output, scaled from the recipe (a starting point; actuals are entered). */
export function scaleRecipe(recipe: Pick<RecipeRow, 'output_qty_base' | 'lines'>, plannedOutputBase: number) {
  return recipe.lines.map((l) => ({ variantId: l.input_variant_id, qtyBase: Math.round((l.qty_base * plannedOutputBase) / recipe.output_qty_base) }));
}

/**
 * Production entry (PRD §15.3–15.5). Raw materials go out (PRODUCTION_CONSUMPTION), the ACTUAL output comes in
 * (PRODUCTION_OUTPUT, never assumed from the recipe), wastage is recorded on the batch, and cost is estimated
 * from the inputs' purchase prices.
 */
export async function recordProduction(
  store: LocalStore,
  input: {
    recipeId?: string | null;
    outputVariantId: string;
    plannedOutputBase?: number | null;
    actualOutputBase: number;
    wastageBase?: number;
    batchNo?: string;
    inputs: { variantId: string; qtyBase: number }[];
    note?: string;
  },
): Promise<{ batchId: string; number: string; costPaise: number }> {
  if (!(input.actualOutputBase > 0)) throw new ValidationError('Enter the actual quantity produced');
  const inputs = input.inputs.filter((i) => i.qtyBase > 0);
  if (inputs.length === 0) throw new ValidationError('Enter the raw materials used');
  if ((input.wastageBase ?? 0) < 0) throw new ValidationError('Wastage cannot be negative');
  const storeId = await defaultStoreId(store);
  return store.write(async (w) => {
    let cost = 0;
    for (const i of inputs) {
      const v = await w.tx.get<{ base_unit: BaseUnit; price_unit: string; purchase_price_paise: number }>(
        'SELECT base_unit, price_unit, purchase_price_paise FROM product_variants WHERE id = ?',
        [i.variantId],
      );
      if (!v) throw new ValidationError('Raw material not found');
      cost += lineTotal(i.qtyBase, v.purchase_price_paise, v.price_unit, v.base_unit);
    }
    const number = await w.nextNumber('PRD');
    const batchId = await w.insert('production_batches', {
      number,
      recipe_id: input.recipeId ?? null,
      output_variant_id: input.outputVariantId,
      planned_output_base: input.plannedOutputBase ?? null,
      actual_output_base: input.actualOutputBase,
      wastage_base: input.wastageBase ?? 0,
      batch_no: input.batchNo ?? null,
      produced_at: w.nowIso(),
      cost_paise: cost,
      note: input.note ?? null,
    });
    for (const i of inputs) {
      await w.insert('production_inputs', { batch_id: batchId, variant_id: i.variantId, qty_base: i.qtyBase });
      await addMovement(w, { variantId: i.variantId, locationId: storeId, qtyDeltaBase: -i.qtyBase, type: 'PRODUCTION_CONSUMPTION', refType: 'production', refId: batchId });
    }
    await addMovement(w, {
      variantId: input.outputVariantId,
      locationId: storeId,
      qtyDeltaBase: input.actualOutputBase,
      type: 'PRODUCTION_OUTPUT',
      refType: 'production',
      refId: batchId,
      unitCostPaise: Math.round(cost / input.actualOutputBase),
    });
    await w.audit('production.record', 'production_batches', batchId, {
      after: { output: input.actualOutputBase, planned: input.plannedOutputBase, wastage: input.wastageBase, cost },
    });
    return { batchId, number, costPaise: cost };
  });
}

export async function listBatches(store: LocalStore, limit = 50) {
  return store.db.all<{
    id: string;
    number: string;
    product_name: string;
    base_unit: BaseUnit;
    planned_output_base: number | null;
    actual_output_base: number;
    wastage_base: number;
    batch_no: string | null;
    produced_at: string;
    cost_paise: number | null;
  }>(
    `SELECT b.id, b.number, p.name AS product_name, v.base_unit, b.planned_output_base, b.actual_output_base, b.wastage_base,
            b.batch_no, b.produced_at, b.cost_paise
       FROM production_batches b JOIN product_variants v ON v.id = b.output_variant_id JOIN products p ON p.id = v.product_id
      ORDER BY b.produced_at DESC LIMIT ?`,
    [limit],
  );
}
