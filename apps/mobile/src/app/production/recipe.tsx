import { useState } from 'react';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { createRecipe, type StockRow } from '@mm/client-data';
import { ProductPicker } from '../../components/ProductPicker';
import { Body, Button, Card, Field, H2, Label, QtySheet, RowItem, Screen, attempt, useToast } from '../../components/ui';
import { useApp } from '../../lib/AppContext';
import { productName, qty } from '../../lib/format';

/** New recipe / bill of materials (UX spec J1): ingredients needed for a given output quantity. */
export default function NewRecipe() {
  const { t } = useTranslation();
  const router = useRouter();
  const toast = useToast();
  const { store, changed } = useApp();
  const [name, setName] = useState('');
  const [output, setOutput] = useState<StockRow | null>(null);
  const [outputQty, setOutputQty] = useState<number | null>(null);
  const [lines, setLines] = useState<{ row: StockRow; qtyBase: number }[]>([]);
  const [picking, setPicking] = useState<'output' | 'input' | null>(null);
  const [qtyFor, setQtyFor] = useState<'output' | StockRow | null>(null);

  const save = async () => {
    const id = await attempt(() =>
      createRecipe(store!, {
        name: name || output!.product_name,
        outputVariantId: output!.variant_id,
        outputQtyBase: outputQty ?? 0,
        lines: lines.map((l) => ({ inputVariantId: l.row.variant_id, qtyBase: l.qtyBase })),
      }),
    );
    if (id) {
      changed();
      toast(t('common.savedOnPhone'));
      router.back();
    }
  };

  return (
    <Screen footer={<Button title={t('common.save')} onPress={save} disabled={!output || !outputQty || lines.length === 0} />}>
      <Field label={t('common.name')} value={name} onChangeText={setName} />
      <Card onPress={() => setPicking('output')}>
        <Label>{t('production.output')}</Label>
        <Body bold>{output ? `${productName(output.product_name, output.name_local)}${outputQty ? ' · ' + qty(outputQty, output.base_unit) : ''}` : '—'}</Body>
      </Card>
      {output ? <Button small variant="secondary" title={t('production.outputQty')} onPress={() => setQtyFor('output')} /> : null}
      <H2>{t('production.ingredients')}</H2>
      {lines.map((l) => (
        <RowItem key={l.row.variant_id} title={l.row.product_name} right={qty(l.qtyBase, l.row.base_unit)} onPress={() => setLines(lines.filter((x) => x !== l))} />
      ))}
      <Button small variant="secondary" title={`+ ${t('production.addRaw')}`} onPress={() => setPicking('input')} />
      {picking ? (
        <ProductPicker
          showFrequent={false}
          onPick={(r) => {
            if (picking === 'output') {
              setOutput(r);
              setQtyFor('output');
            } else setQtyFor(r);
            setPicking(null);
          }}
        />
      ) : null}
      <QtySheet
        visible={qtyFor != null}
        title={qtyFor === 'output' ? t('production.outputQty') : (qtyFor as StockRow | null)?.product_name ?? ''}
        baseUnit={qtyFor === 'output' ? (output?.base_unit ?? 'g') : ((qtyFor as StockRow | null)?.base_unit ?? 'g')}
        onClose={() => setQtyFor(null)}
        onSubmit={({ qtyBase }) => {
          if (qtyFor === 'output') setOutputQty(qtyBase);
          else if (qtyFor) setLines([...lines.filter((l) => l.row.variant_id !== (qtyFor as StockRow).variant_id), { row: qtyFor as StockRow, qtyBase }]);
          setQtyFor(null);
        }}
      />
    </Screen>
  );
}
