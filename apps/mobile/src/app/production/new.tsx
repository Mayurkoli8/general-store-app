import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { listRecipes, listStock, recordProduction, scaleRecipe, type StockRow } from '@mm/client-data';
import { ProductPicker } from '../../components/ProductPicker';
import { Body, Button, Card, Chip, Chips, Field, H2, Label, QtySheet, RowItem, Screen, Small, attempt, useToast } from '../../components/ui';
import { useApp, useLocal } from '../../lib/AppContext';
import { inr, productName, qty } from '../../lib/format';

type Target = 'planned' | 'actual' | 'wastage' | { input: string } | 'addInput';

/**
 * New production batch (UX spec J2): pick a recipe (or a product), set the planned quantity,
 * correct the raw materials to what was really used, and enter the ACTUAL output — it is never assumed.
 */
export default function NewBatch() {
  const params = useLocalSearchParams<{ recipeId?: string }>();
  const { t } = useTranslation();
  const router = useRouter();
  const toast = useToast();
  const { store, changed } = useApp();
  const { data: recipes } = useLocal((s) => listRecipes(s));
  const [recipeId, setRecipeId] = useState<string | null>(params.recipeId ?? null);
  const [output, setOutput] = useState<StockRow | null>(null);
  const [planned, setPlanned] = useState<number | null>(null);
  const [actual, setActual] = useState<number | null>(null);
  const [wastage, setWastage] = useState(0);
  const [inputs, setInputs] = useState<{ row: StockRow; qtyBase: number }[]>([]);
  const [batchNo, setBatchNo] = useState('');
  const [editing, setEditing] = useState<Target | null>(null);
  const [picking, setPicking] = useState<'output' | 'input' | null>(null);
  const [pendingInput, setPendingInput] = useState<StockRow | null>(null);
  const recipe = recipes?.find((r) => r.id === recipeId);

  // Choosing a recipe sets the output product.
  const { data: recipeOutput } = useLocal((s) => (recipe ? listStock(s, { variantIds: [recipe.output_variant_id] }) : Promise.resolve([])), [recipe?.id]);
  useEffect(() => {
    if (recipeOutput?.[0]) setOutput(recipeOutput[0]);
  }, [recipeOutput]);

  // Scale the recipe's ingredients whenever the planned quantity changes.
  const { data: scaledRows } = useLocal(
    async (s) => {
      if (!recipe || !planned) return null;
      const scaled = scaleRecipe(recipe, planned);
      const rows = await listStock(s, { variantIds: scaled.map((x) => x.variantId) });
      return scaled.map((x) => ({ row: rows.find((r) => r.variant_id === x.variantId)!, qtyBase: x.qtyBase })).filter((x) => x.row);
    },
    [recipe?.id, planned],
  );
  useEffect(() => {
    if (scaledRows) setInputs(scaledRows);
  }, [scaledRows]);

  const baseUnit = output?.base_unit ?? 'g';
  const save = async () => {
    const res = await attempt(() =>
      recordProduction(store!, {
        recipeId,
        outputVariantId: output!.variant_id,
        plannedOutputBase: planned,
        actualOutputBase: actual ?? 0,
        wastageBase: wastage,
        batchNo: batchNo || undefined,
        inputs: inputs.map((i) => ({ variantId: i.row.variant_id, qtyBase: i.qtyBase })),
      }),
    );
    if (res) {
      changed();
      toast(`${res.number} · ${inr(res.costPaise)}`);
      router.back();
    }
  };

  const editingInput = typeof editing === 'object' && editing ? inputs.find((i) => i.row.variant_id === editing.input) : undefined;

  return (
    <Screen footer={<Button title={t('production.save')} onPress={save} disabled={!output || !actual || inputs.length === 0} />}>
      {(recipes ?? []).length ? (
        <>
          <Label>{t('production.recipe')}</Label>
          <Chips>
            {(recipes ?? []).map((r) => (
              <Chip key={r.id} label={r.name} selected={recipeId === r.id} onPress={() => setRecipeId(r.id)} />
            ))}
          </Chips>
        </>
      ) : null}
      <Card onPress={() => setPicking('output')}>
        <Label>{t('production.output')}</Label>
        <Body bold>{output ? productName(output.product_name, output.name_local) : '—'}</Body>
      </Card>
      {picking ? <ProductPicker showFrequent={false} onPick={(r) => (picking === 'output' ? (setOutput(r), setPicking(null)) : (setPendingInput(r), setPicking(null)))} /> : null}

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <RowItem title={t('production.planned')} right={planned ? qty(planned, baseUnit) : '—'} onPress={() => setEditing('planned')} />
        </View>
        <View style={{ flex: 1 }}>
          <RowItem title={t('production.actual')} right={actual ? qty(actual, baseUnit) : '—'} tone={actual ? 'success' : 'warn'} onPress={() => setEditing('actual')} />
        </View>
      </View>
      <RowItem title={t('production.wastage')} right={qty(wastage, baseUnit)} onPress={() => setEditing('wastage')} />

      <H2>{t('production.rawUsed')}</H2>
      <Small>{t('production.rawHint')}</Small>
      {inputs.map((i) => (
        <RowItem
          key={i.row.variant_id}
          title={productName(i.row.product_name, i.row.name_local)}
          subtitle={`${t('stock.onHand')} ${qty(i.row.on_hand, i.row.base_unit)}`}
          right={qty(i.qtyBase, i.row.base_unit)}
          tone={i.qtyBase > i.row.on_hand ? 'danger' : undefined}
          onPress={() => setEditing({ input: i.row.variant_id })}
        />
      ))}
      <Button small variant="secondary" title={`+ ${t('production.addRaw')}`} onPress={() => setPicking('input')} />
      <Field label={`${t('production.batchNo')} (${t('common.optional')})`} value={batchNo} onChangeText={setBatchNo} />

      <QtySheet
        visible={editing === 'planned' || editing === 'actual' || editing === 'wastage'}
        title={editing === 'planned' ? t('production.planned') : editing === 'actual' ? t('production.actual') : t('production.wastage')}
        baseUnit={baseUnit}
        onClose={() => setEditing(null)}
        onSubmit={({ qtyBase }) => {
          if (editing === 'planned') setPlanned(qtyBase);
          if (editing === 'actual') setActual(qtyBase);
          if (editing === 'wastage') setWastage(qtyBase);
          setEditing(null);
        }}
      />
      <QtySheet
        visible={!!editingInput || !!pendingInput}
        title={(editingInput?.row ?? pendingInput)?.product_name ?? ''}
        baseUnit={(editingInput?.row ?? pendingInput)?.base_unit ?? 'g'}
        initialBase={editingInput?.qtyBase}
        onClose={() => (setEditing(null), setPendingInput(null))}
        extraActions={editingInput ? [{ label: t('common.remove'), onPress: () => (setInputs(inputs.filter((x) => x !== editingInput)), setEditing(null)) }] : undefined}
        onSubmit={({ qtyBase }) => {
          if (editingInput) setInputs(inputs.map((x) => (x === editingInput ? { ...x, qtyBase } : x)));
          else if (pendingInput) setInputs([...inputs.filter((x) => x.row.variant_id !== pendingInput.variant_id), { row: pendingInput, qtyBase }]);
          setEditing(null);
          setPendingInput(null);
        }}
      />
    </Screen>
  );
}
