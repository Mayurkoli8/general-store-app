import { useState } from 'react';
import { View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { adjustStock, listStock, movementHistory, stockByLocation, updateVariantPrices } from '@mm/client-data';
import { defaultEntryUnit, fromBase, toBase } from '@mm/core';
import { Badge, Body, Button, Card, Field, H2, Label, Loading, PromptSheet, QtySheet, RowItem, Screen, Small, StaleBanner, Stat, attempt, ok, useToast } from '../../components/ui';
import { useApp, useLocal } from '../../lib/AppContext';
import { dateTime, inr, parseNumber, parseRupees, productName, qty } from '../../lib/format';
import { space } from '../../lib/theme';

/** Product detail (UX spec C2): stock by location, totals, and the movement history that explains every change. */
export default function ProductDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const toast = useToast();
  const { store, changed } = useApp();
  const { data: rows } = useLocal((s) => listStock(s, { variantIds: [id] }), [id]);
  const { data: locations } = useLocal((s) => stockByLocation(s, id), [id]);
  const { data: hist } = useLocal((s) => movementHistory(s, id), [id]);
  const [mode, setMode] = useState<null | 'ADJUSTMENT' | 'DAMAGED'>(null);
  const [pending, setPending] = useState<number | null>(null);
  const [prices, setPrices] = useState<null | { retail: string; wholesale: string; purchase: string; min: string }>(null);
  const r = rows?.[0];
  if (!r || !hist) return <Loading />;
  const u = r.base_unit;

  const typeLabel: Record<string, string> = {
    OPENING_STOCK: t('product.openingStock'),
    PURCHASE_RECEIVED: t('stock.purchased'),
    RETAIL_SALE: t('stock.sold'),
    WHOLESALE_DELIVERY: t('stock.delivered'),
    TRANSFER_OUT: '→ ' + t('trip.vehicle'),
    TRANSFER_IN: '← ' + t('trip.vehicle'),
    DAMAGED: t('stock.damaged'),
    ADJUSTMENT: t('stock.adjust'),
    CUSTOMER_RETURN: t('stock.returned'),
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: r.product_name }} />
      <StaleBanner />
      <View style={{ gap: space(1) }}>
        <Body bold>{productName(r.product_name, r.name_local)}</Body>
        <View style={{ flexDirection: 'row', gap: space(2) }}>
          <Badge label={r.variant_name} />
          <Badge label={t(`product.${r.source}`)} tone="info" />
          {r.level !== 'OK' ? <Badge label={t(`stock.${r.level.toLowerCase()}`)} tone={r.level === 'LOW' ? 'warn' : 'danger'} /> : null}
        </View>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(3) }}>
        <Stat label={t('stock.available')} value={qty(r.available, u)} />
        <Stat label={t('stock.onHand')} value={qty(r.on_hand, u)} />
        <Stat label={t('stock.reserved')} value={qty(r.reserved, u)} />
      </View>
      <Card>
        <Label>{t('stock.byLocation')}</Label>
        {(locations ?? []).map((l) => (
          <Body key={l.location_id}>
            {l.name}: {qty(l.qty, u)}
          </Body>
        ))}
        <Small>
          {t('stock.purchased')} {qty(hist.summary.purchased, u)} · {t('stock.sold')} {qty(hist.summary.sold, u)} · {t('stock.delivered')}{' '}
          {qty(hist.summary.delivered, u)} · {t('stock.damaged')} {qty(hist.summary.damaged, u)}
        </Small>
        <Small>
          {t('product.retailPrice')} {inr(r.retail_price_paise)}/{r.price_unit} · {t('product.wholesalePrice')} {inr(r.wholesale_price_paise)}/{r.price_unit}
          {store?.can('prices.view_purchase') ? ` · ${t('stock.value')} ${inr(Math.round((r.on_hand * r.purchase_price_paise) / (r.price_unit === 'kg' || r.price_unit === 'l' ? 1000 : 1)))}` : ''}
        </Small>
      </Card>
      {store?.can('products.manage') && !prices ? (
        <Button
          title={t('product.editPrices')}
          variant="ghost"
          onPress={() =>
            setPrices({
              retail: String(r.retail_price_paise / 100),
              wholesale: String(r.wholesale_price_paise / 100),
              purchase: String(r.purchase_price_paise / 100),
              min: String(fromBase(r.min_stock_base, defaultEntryUnit(u), u)),
            })
          }
        />
      ) : null}
      {prices ? (
        <Card>
          <Field label={`${t('product.retailPrice')} ₹/${r.price_unit}`} value={prices.retail} onChangeText={(v) => setPrices({ ...prices, retail: v })} keyboardType="decimal-pad" />
          <Field label={`${t('product.wholesalePrice')} ₹/${r.price_unit}`} value={prices.wholesale} onChangeText={(v) => setPrices({ ...prices, wholesale: v })} keyboardType="decimal-pad" />
          <Field label={`${t('product.purchasePrice')} ₹/${r.price_unit}`} value={prices.purchase} onChangeText={(v) => setPrices({ ...prices, purchase: v })} keyboardType="decimal-pad" />
          <Field label={`${t('product.minStock')} (${defaultEntryUnit(u)})`} value={prices.min} onChangeText={(v) => setPrices({ ...prices, min: v })} keyboardType="decimal-pad" />
          <View style={{ flexDirection: 'row', gap: space(2) }}>
            <Button title={t('common.cancel')} variant="secondary" onPress={() => setPrices(null)} style={{ flex: 1 }} />
            <Button
              title={t('common.save')}
              style={{ flex: 1 }}
              onPress={async () => {
                const done = await ok(() =>
                  updateVariantPrices(store!, id, {
                    retailPricePaise: parseRupees(prices.retail) ?? undefined,
                    wholesalePricePaise: parseRupees(prices.wholesale) ?? undefined,
                    purchasePricePaise: parseRupees(prices.purchase) ?? undefined,
                    minStockBase: parseNumber(prices.min) != null ? toBase(parseNumber(prices.min)!, defaultEntryUnit(u), u) : undefined,
                  }),
                );
                if (done) {
                  setPrices(null);
                  changed();
                  toast(t('common.savedOnPhone'));
                }
              }}
            />
          </View>
        </Card>
      ) : null}
      {store?.can('stock.adjust') ? (
        <View style={{ flexDirection: 'row', gap: space(3) }}>
          <Button title={t('stock.adjust')} variant="secondary" onPress={() => setMode('ADJUSTMENT')} style={{ flex: 1 }} />
          <Button title={t('stock.damaged')} variant="secondary" onPress={() => setMode('DAMAGED')} style={{ flex: 1 }} />
        </View>
      ) : null}

      <H2>{t('stock.history')}</H2>
      <View>
        {hist.rows.map((m) => (
          <RowItem
            key={m.id}
            title={`${typeLabel[m.type] ?? m.type} · ${m.location_name}`}
            subtitle={`${dateTime(m.occurred_at)}${m.created_by_name ? ' · ' + m.created_by_name : ''}${m.note ? ' · ' + m.note : ''}`}
            right={(m.qty_delta_base > 0 ? '+' : '') + qty(m.qty_delta_base, u)}
            rightSub={`${qty(m.before, u)} → ${qty(m.after, u)}`}
          />
        ))}
      </View>

      <QtySheet
        visible={mode != null && pending == null}
        title={mode === 'DAMAGED' ? t('stock.damaged') : t('stock.counted')}
        baseUnit={u}
        initialBase={mode === 'ADJUSTMENT' ? r.on_hand : undefined}
        onClose={() => setMode(null)}
        onSubmit={({ qtyBase }) => setPending(qtyBase)}
      />
      <PromptSheet
        visible={pending != null}
        title={t('common.reason')}
        label={t('stock.reasonRequired')}
        onClose={() => {
          setPending(null);
          setMode(null);
        }}
        onSubmit={async (reason) => {
          const res = await attempt(() =>
            adjustStock(store!, mode === 'DAMAGED' ? { variantId: id, deltaBase: pending!, type: 'DAMAGED', reason } : { variantId: id, countedBase: pending!, reason }),
          );
          setPending(null);
          setMode(null);
          if (res) {
            changed();
            toast(`${qty(res.before, u)} → ${qty(res.after, u)}`);
          }
        }}
      />
    </Screen>
  );
}
