import { describe, expect, it } from 'vitest';
import { ENTITIES, SYSTEM_ROLES, uuidv7 } from '@mm/core';
import { openNodeDb } from '../src/node';
import { LocalStore, createProduct, createRecipe, listBatches, listRecipes, listStock, migrate, putRow, recordProduction, scaleRecipe } from '../src';

async function setup(role: keyof typeof SYSTEM_ROLES = 'OWNER') {
  const db = openNodeDb();
  await migrate(db);
  await putRow(db, ENTITIES.stock_locations, { id: uuidv7(), business_id: 'b', created_at: new Date().toISOString(), name: 'Main store', type: 'STORE', is_default: true, is_active: true, version: 1 });
  const session = { businessId: 'b', userId: uuidv7(), deviceId: uuidv7(), deviceCode: 'D1', permissions: new Set<string>(SYSTEM_ROLES[role].permissions) };
  return { db, store: new LocalStore(db, session) };
}
const onHand = async (s: LocalStore, id: string) => (await listStock(s, { variantIds: [id] }))[0].on_hand;

describe('In-house production (PRD §15)', () => {
  it('consumes raw materials, adds the actual output (not the theoretical one), records wastage and cost', async () => {
    const { store } = await setup();
    const raw = async (name: string, kg: number, priceRs: number) =>
      (await createProduct(store, { name, source: 'EXTERNAL', kind: 'RAW_MATERIAL', baseUnit: 'g', variants: [{ name: 'Loose', priceUnit: 'kg', purchasePricePaise: priceRs * 100, openingStockBase: kg * 1000 }] })).variantIds[0];
    const chilli = await raw('Chilli', 50, 200);
    const coriander = await raw('Coriander', 30, 100);
    const masala = (await createProduct(store, { name: 'Special Masala', source: 'IN_HOUSE', baseUnit: 'g', variants: [{ name: 'Loose', priceUnit: 'kg' }] })).variantIds[0];

    // Recipe: 2 kg chilli + 1 kg coriander → 3 kg masala
    const recipeId = await createRecipe(store, { name: 'Special Masala', outputVariantId: masala, outputQtyBase: 3000, lines: [{ inputVariantId: chilli, qtyBase: 2000 }, { inputVariantId: coriander, qtyBase: 1000 }] });
    const [recipe] = await listRecipes(store);
    expect(recipe.lines.map((l) => [l.name, l.qty_base])).toEqual([['Chilli', 2000], ['Coriander', 1000]]);

    // Plan 30 kg → scaled 20 kg chilli + 10 kg coriander; actual output only 28.5 kg with 1.5 kg wastage
    const scaled = scaleRecipe(recipe, 30000);
    expect(scaled).toEqual([{ variantId: chilli, qtyBase: 20000 }, { variantId: coriander, qtyBase: 10000 }]);
    const res = await recordProduction(store, { recipeId, outputVariantId: masala, plannedOutputBase: 30000, actualOutputBase: 28500, wastageBase: 1500, batchNo: 'B-001', inputs: scaled });
    expect(res.costPaise).toBe(20 * 20000 + 10 * 10000); // ₹4,000 + ₹1,000
    expect(await onHand(store, chilli)).toBe(30000);
    expect(await onHand(store, coriander)).toBe(20000);
    expect(await onHand(store, masala)).toBe(28500);
    const [batch] = await listBatches(store);
    expect(batch).toMatchObject({ actual_output_base: 28500, planned_output_base: 30000, wastage_base: 1500, batch_no: 'B-001', cost_paise: 500000 });
  });

  it('requires the actual output and the production permission', async () => {
    const { store } = await setup();
    const p = (await createProduct(store, { name: 'X', source: 'IN_HOUSE', baseUnit: 'g', variants: [{ name: 'L', priceUnit: 'kg' }] })).variantIds[0];
    await expect(recordProduction(store, { outputVariantId: p, actualOutputBase: 0, inputs: [{ variantId: p, qtyBase: 1 }] })).rejects.toThrow(/actual/);
    const rep = new LocalStore(store.db, { ...store.session, permissions: new Set(SYSTEM_ROLES.SALES_REP.permissions) });
    await expect(recordProduction(rep, { outputVariantId: p, actualOutputBase: 10, inputs: [{ variantId: p, qtyBase: 1 }] })).rejects.toThrow(/permission/);
  });
});
