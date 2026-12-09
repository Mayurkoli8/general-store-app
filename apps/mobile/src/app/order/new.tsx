import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { createOrder, getRetailer, lastOrderLines, listRetailers, listStock, type StockRow } from '@mm/client-data';
import { lineTotal } from '@mm/core';
import { ProductPicker } from '../../components/ProductPicker';
import { Body, Button, Card, Empty, Field, H2, QtySheet, RowItem, Screen, SearchBar, Small, attempt, useToast } from '../../components/ui';
import { useApp, useLocal } from '../../lib/AppContext';
import { inr, productName, qty, shortDate } from '../../lib/format';
import { space } from '../../lib/theme';

interface Line {
  row: StockRow;
  qtyBase: number;
  ratePaise: number;
}

/**
 * New wholesale order (UX spec G2) — built for a sales rep standing in a village shop with no signal.
 * 1) pick retailer  2) add products  3) review & save. Saved orders live on the phone until synced.
 */
export default function NewOrder() {
  const params = useLocalSearchParams<{ retailerId?: string }>();
  const { t } = useTranslation();
  const router = useRouter();
  const toast = useToast();
  const { store, changed } = useApp();
  const [retailerId, setRetailerId] = useState<string | null>(params.retailerId ?? null);
  const [search, setSearch] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [editing, setEditing] = useState<{ row: StockRow; index: number | null } | null>(null);
  const [notes, setNotes] = useState('');
  const canEditRate = store?.can('orders.edit');

  const { data: retailers } = useLocal((s) => (retailerId ? Promise.resolve([]) : listRetailers(s, { search })), [search, retailerId]);
  const { data: retailer } = useLocal((s) => (retailerId ? getRetailer(s, retailerId) : Promise.resolve(undefined)), [retailerId]);
  const { data: last } = useLocal(async (s) => {
    if (!retailerId) return null;
    const ls = await lastOrderLines(s, retailerId);
    if (!ls.length) return null;
    const rows = await listStock(s, { variantIds: ls.map((l) => l.variantId) });
    return ls.map((l) => ({ row: rows.find((r) => r.variant_id === l.variantId)!, qtyBase: l.qtyBase, ratePaise: l.ratePaise })).filter((l) => l.row);
  }, [retailerId]);
  useEffect(() => setLines([]), [retailerId]);

  const total = lines.reduce((a, l) => a + lineTotal(l.qtyBase, l.ratePaise, l.row.price_unit, l.row.base_unit), 0);

  const save = async () => {
    const res = await attempt(() =>
      createOrder(store!, {
        retailerId: retailerId!,
        notes: notes || undefined,
        lines: lines.map((l) => ({ variantId: l.row.variant_id, qtyBase: l.qtyBase, ratePaise: l.ratePaise, rateUnit: l.row.price_unit })),
      }),
    );
    if (res) {
      changed();
      toast(`${t('order.saved')} · ${res.number}`);
      router.back();
    }
  };

  if (!retailerId) {
    return (
      <Screen>
        <H2 style={{ marginTop: 0 }}>1 · {t('order.pickRetailer')}</H2>
        <SearchBar value={search} onChangeText={setSearch} />
        <View>
          {(retailers ?? []).length === 0 ? <Empty /> : null}
          {(retailers ?? []).map((r) => (
            <RowItem key={r.id} title={r.shop_name} subtitle={[r.area_name, r.owner_name].filter(Boolean).join(' · ')} onPress={() => setRetailerId(r.id)} />
          ))}
        </View>
        <Button variant="secondary" title={`+ ${t('retailer.add')}`} onPress={() => router.push('/retailer/new')} />
      </Screen>
    );
  }

  return (
    <Screen
      footer={
        <>
          <Body bold>
            {t('common.total')}: {inr(total)}
          </Body>
          <Button title={t('order.saveOrder')} onPress={save} disabled={lines.length === 0} />
        </>
      }
    >
      <Card onPress={params.retailerId ? undefined : () => setRetailerId(null)}>
        <Body bold>{retailer?.shop_name}</Body>
        <Small>
          {[retailer?.area_name, retailer?.last_order_at ? `${t('order.lastOrder')} ${shortDate(retailer.last_order_at)}` : null].filter(Boolean).join(' · ')}
        </Small>
        {store?.can('retailers.view_balance') && retailer ? <Small>{t('retailer.balance')}: {inr(retailer.balance_paise)}</Small> : null}
      </Card>
      {last && lines.length === 0 ? <Button variant="secondary" title={t('order.repeat')} onPress={() => setLines(last)} /> : null}

      <H2>2 · {t('order.addProducts')}</H2>
      <ProductPicker onPick={(row) => setEditing({ row, index: null })} showFrequent={false} priceKind="wholesale" />

      <H2>3 · {t('order.review')}</H2>
      {lines.length === 0 ? <Empty /> : null}
      <View>
        {lines.map((l, i) => (
          <View key={l.row.variant_id + i} style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <RowItem
                title={productName(l.row.product_name, l.row.name_local)}
                subtitle={`${qty(l.qtyBase, l.row.base_unit)} × ${inr(l.ratePaise)}/${l.row.price_unit}`}
                right={inr(lineTotal(l.qtyBase, l.ratePaise, l.row.price_unit, l.row.base_unit))}
                onPress={() => setEditing({ row: l.row, index: i })}
              />
            </View>
            <Button small variant="ghost" title="✕" onPress={() => setLines(lines.filter((_, j) => j !== i))} />
          </View>
        ))}
      </View>
      <Field label={`${t('common.notes')} (${t('common.optional')})`} value={notes} onChangeText={setNotes} />

      <QtySheet
        visible={editing != null}
        title={editing ? productName(editing.row.product_name, editing.row.name_local) : ''}
        baseUnit={editing?.row.base_unit ?? 'g'}
        initialBase={editing?.index != null ? lines[editing.index].qtyBase : undefined}
        askRate={canEditRate}
        rateUnit={editing?.row.price_unit}
        initialRatePaise={editing?.index != null ? lines[editing.index].ratePaise : editing?.row.wholesale_price_paise}
        onClose={() => setEditing(null)}
        onSubmit={({ qtyBase, ratePaise }) => {
          const line = { row: editing!.row, qtyBase, ratePaise: ratePaise ?? editing!.row.wholesale_price_paise };
          setLines(editing!.index != null ? lines.map((l, j) => (j === editing!.index ? line : l)) : [...lines, line]);
          setEditing(null);
        }}
      />
    </Screen>
  );
}
