import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { createPurchase, createSupplier, listSuppliers, type StockRow } from '@mm/client-data';
import { lineTotal } from '@mm/core';
import { ProductPicker } from '../../components/ProductPicker';
import { Body, Button, Chip, Chips, Field, H2, Label, PromptSheet, QtySheet, RowItem, Screen, attempt, useToast } from '../../components/ui';
import { useApp, useLocal } from '../../lib/AppContext';
import { inr, parseRupees, productName, qty, todayDate } from '../../lib/format';
import { space } from '../../lib/theme';

interface Line {
  row: StockRow;
  qtyBase: number;
  ratePaise: number;
}

/**
 * Purchase entry (UX spec E2, PRD §8). "Save draft" never changes stock;
 * "Goods received" adds stock and updates the supplier balance.
 */
export default function NewPurchase() {
  const { t } = useTranslation();
  const router = useRouter();
  const toast = useToast();
  const { store, changed } = useApp();
  const { data: suppliers } = useLocal((s) => listSuppliers(s));
  const [supplierId, setSupplierId] = useState<string | null>(null);
  const [invoice, setInvoice] = useState('');
  const [date, setDate] = useState(todayDate());
  const [charges, setCharges] = useState('');
  const [paid, setPaid] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [editing, setEditing] = useState<StockRow | null>(null);
  const [addingSupplier, setAddingSupplier] = useState(false);

  const subtotal = lines.reduce((a, l) => a + lineTotal(l.qtyBase, l.ratePaise, l.row.price_unit, l.row.base_unit), 0);
  const total = subtotal + (parseRupees(charges) ?? 0);

  const save = async (receive: 'NONE' | 'ALL') => {
    const paidPaise = parseRupees(paid) ?? 0;
    const id = await attempt(() =>
      createPurchase(store!, {
        supplierId: supplierId!,
        invoiceNo: invoice || undefined,
        purchaseDate: date,
        chargesPaise: parseRupees(charges) ?? 0,
        lines: lines.map((l) => ({ variantId: l.row.variant_id, qtyBase: l.qtyBase, ratePaise: l.ratePaise, rateUnit: l.row.price_unit })),
        receive,
        payment: paidPaise > 0 ? { amountPaise: paidPaise, mode: 'CASH' } : undefined,
      }),
    );
    if (id) {
      changed();
      toast(t('common.savedOnPhone'));
      router.back();
    }
  };

  const ready = !!supplierId && lines.length > 0;
  return (
    <Screen
      footer={
        <>
          <Body bold>
            {t('common.total')}: {inr(total)}
          </Body>
          <View style={{ flexDirection: 'row', gap: space(2) }}>
            <Button title={t('purchase.saveDraft')} variant="secondary" small onPress={() => save('NONE')} disabled={!ready} style={{ flex: 1 }} />
            <Button title={t('purchase.received')} onPress={() => save('ALL')} disabled={!ready} style={{ flex: 1 }} />
          </View>
        </>
      }
    >
      <Label>{t('purchase.supplier')}</Label>
      <Chips>
        {(suppliers ?? []).map((s) => (
          <Chip key={s.id} label={s.name} selected={supplierId === s.id} onPress={() => setSupplierId(s.id)} />
        ))}
        <Chip label={`+ ${t('purchase.addSupplier')}`} onPress={() => setAddingSupplier(true)} />
      </Chips>
      <View style={{ flexDirection: 'row', gap: space(2) }}>
        <View style={{ flex: 1 }}>
          <Field label={t('purchase.invoice')} value={invoice} onChangeText={setInvoice} />
        </View>
        <View style={{ flex: 1 }}>
          <Field label={t('trip.date')} value={date} onChangeText={setDate} />
        </View>
      </View>
      <H2>{t('order.addProducts')}</H2>
      <ProductPicker onPick={setEditing} showFrequent={false} />
      {lines.map((l, i) => (
        <View key={l.row.variant_id + i} style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <RowItem
              title={productName(l.row.product_name, l.row.name_local)}
              subtitle={`${qty(l.qtyBase, l.row.base_unit)} × ${inr(l.ratePaise)}/${l.row.price_unit}`}
              right={inr(lineTotal(l.qtyBase, l.ratePaise, l.row.price_unit, l.row.base_unit))}
            />
          </View>
          <Button small variant="ghost" title="✕" onPress={() => setLines(lines.filter((_, j) => j !== i))} />
        </View>
      ))}
      <Field label={`${t('common.charges')} (₹)`} value={charges} onChangeText={setCharges} keyboardType="decimal-pad" />
      <Field label={`${t('purchase.paidNow')} (₹)`} value={paid} onChangeText={setPaid} keyboardType="decimal-pad" />

      <QtySheet
        visible={editing != null}
        title={editing ? productName(editing.product_name, editing.name_local) : ''}
        baseUnit={editing?.base_unit ?? 'g'}
        askRate
        rateUnit={editing?.price_unit}
        initialRatePaise={editing?.purchase_price_paise || undefined}
        onClose={() => setEditing(null)}
        onSubmit={({ qtyBase, ratePaise }) => {
          setLines([...lines, { row: editing!, qtyBase, ratePaise: ratePaise ?? 0 }]);
          setEditing(null);
        }}
      />
      <PromptSheet
        visible={addingSupplier}
        title={t('purchase.addSupplier')}
        label={t('common.name')}
        onClose={() => setAddingSupplier(false)}
        onSubmit={async (name) => {
          const id = await attempt(() => createSupplier(store!, { name }));
          setAddingSupplier(false);
          if (id) {
            setSupplierId(id);
            changed();
          }
        }}
      />
    </Screen>
  );
}
