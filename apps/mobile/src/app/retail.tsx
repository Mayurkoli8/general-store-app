import { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { recordRetailSale, type StockRow } from '@mm/client-data';
import { lineTotal } from '@mm/core';
import { ProductPicker } from '../components/ProductPicker';
import { Body, Button, Chip, Chips, Empty, H2, QtySheet, RowItem, Screen, StaleBanner, attempt, useToast } from '../components/ui';
import { useApp } from '../lib/AppContext';
import { inr, productName, qty } from '../lib/format';
import { space } from '../lib/theme';

interface Line {
  row: StockRow;
  qtyBase: number;
  unit: string;
  ratePaise: number;
}

/**
 * Quick retail stock-out (UX spec D1, PRD §9.1): tap products, enter quantities, save.
 * No customer bill needed; optional "Bill" mode prices the lines.
 */
export default function Retail() {
  const { t } = useTranslation();
  const toast = useToast();
  const { store, changed } = useApp();
  const [lines, setLines] = useState<Line[]>([]);
  const [editing, setEditing] = useState<{ row: StockRow; index: number | null } | null>(null);
  const [mode, setMode] = useState<'STOCK_OUT' | 'BILL'>('STOCK_OUT');
  const billing = mode === 'BILL';
  const total = lines.reduce((a, l) => a + lineTotal(l.qtyBase, l.ratePaise, l.row.price_unit, l.row.base_unit), 0);

  const save = async () => {
    const res = await attempt(() =>
      recordRetailSale(store!, {
        mode,
        lines: lines.map((l) => ({ variantId: l.row.variant_id, qtyBase: l.qtyBase, enteredUnit: l.unit, ratePaise: l.ratePaise, rateUnit: l.row.price_unit })),
        paymentMode: billing ? 'CASH' : undefined,
      }),
    );
    if (res) {
      changed();
      toast(t('retail.reduced', { count: lines.length }) + (billing ? ` · ${inr(res.totalPaise)}` : ''));
      setLines([]);
    }
  };

  return (
    <Screen
      footer={
        <>
          {billing ? <Body bold>{t('common.total')}: {inr(total)}</Body> : null}
          <Button title={t('retail.saveStockOut', { count: lines.length })} onPress={save} disabled={lines.length === 0} />
        </>
      }
    >
      <StaleBanner />
      {store?.can('retail.bill') ? (
        <Chips>
          <Chip label={t('retail.title')} selected={!billing} onPress={() => setMode('STOCK_OUT')} />
          <Chip label={t('common.billMode')} selected={billing} onPress={() => setMode('BILL')} />
        </Chips>
      ) : null}
      <ProductPicker onPick={(row) => setEditing({ row, index: null })} priceKind="retail" />
      <H2>
        {lines.length} · {t('common.qty')}
      </H2>
      {lines.length === 0 ? <Empty text={t('retail.empty')} /> : null}
      <View>
        {lines.map((l, i) => (
          <View key={l.row.variant_id + i} style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
            <View style={{ flex: 1 }}>
              <RowItem
                title={productName(l.row.product_name, l.row.name_local)}
                subtitle={billing ? `${inr(l.ratePaise)}/${l.row.price_unit}` : l.row.variant_name}
                right={qty(l.qtyBase, l.row.base_unit)}
                onPress={() => setEditing({ row: l.row, index: i })}
              />
            </View>
            <Button small variant="ghost" title="✕" onPress={() => setLines(lines.filter((_, j) => j !== i))} />
          </View>
        ))}
      </View>
      <QtySheet
        visible={editing != null}
        title={editing ? productName(editing.row.product_name, editing.row.name_local) : ''}
        baseUnit={editing?.row.base_unit ?? 'g'}
        initialBase={editing?.index != null ? lines[editing.index].qtyBase : undefined}
        askRate={billing}
        rateUnit={editing?.row.price_unit}
        initialRatePaise={editing?.index != null ? lines[editing.index].ratePaise : editing?.row.retail_price_paise}
        onClose={() => setEditing(null)}
        onSubmit={({ qtyBase, unit, ratePaise }) => {
          const line = { row: editing!.row, qtyBase, unit, ratePaise: ratePaise ?? editing!.row.retail_price_paise };
          setLines(editing!.index != null ? lines.map((l, j) => (j === editing!.index ? line : l)) : [...lines, line]);
          setEditing(null);
        }}
      />
    </Screen>
  );
}
