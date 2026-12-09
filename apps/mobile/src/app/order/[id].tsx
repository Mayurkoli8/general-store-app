import { useState } from 'react';
import { View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { editOrderLines, getOrder, transitionOrder } from '@mm/client-data';
import { ORDER_EDITABLE } from '@mm/core';
import { Badge, Body, Button, Card, H2, Loading, PromptSheet, QtySheet, RowItem, Screen, Small, ok, useToast } from '../../components/ui';
import { useApp, useLocal } from '../../lib/AppContext';
import { dateTime, inr, qty } from '../../lib/format';
import { colors, space } from '../../lib/theme';

/** Order detail (UX spec G3): lines, totals, status actions, and the full edit history. */
export default function OrderDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const router = useRouter();
  const toast = useToast();
  const { store, changed } = useApp();
  const { data } = useLocal((s) => getOrder(s, id), [id]);
  const [cancelling, setCancelling] = useState(false);
  const [editIdx, setEditIdx] = useState<number | null>(null);
  if (!data) return <Loading />;
  const { order: o, lines, events } = data;
  const editable = ORDER_EDITABLE.includes(o.status) && store?.can('orders.edit');

  const act = async (fn: () => Promise<unknown>) => {
    if (await ok(fn)) {
      changed();
      toast(t('common.savedOnPhone'));
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: o.number }} />
      <Card onPress={() => router.push({ pathname: '/retailer/[id]', params: { id: o.retailer_id } })}>
        <Body bold>{o.shop_name}</Body>
        <Small>{[o.area_name, dateTime(o.order_date), o.rep_name].filter(Boolean).join(' · ')}</Small>
        <Badge label={t(`order.${o.status}`)} tone={o.status === 'CANCELLED' ? 'danger' : o.status.includes('DELIVERED') ? 'success' : 'info'} />
      </Card>
      {o.trip_id ? (
        <Card style={{ backgroundColor: colors.warnSoft }}>
          <Small color={colors.warn}>{t('order.lockedOnTrip')}</Small>
        </Card>
      ) : null}

      <View>
        {lines.map((l, i) => (
          <RowItem
            key={l.id}
            title={l.product_name}
            subtitle={`${qty(l.qty_base, l.base_unit)} × ${inr(l.rate_paise)}/${l.rate_unit}`}
            right={inr(l.line_total_paise)}
            onPress={editable ? () => setEditIdx(i) : undefined}
          />
        ))}
        <RowItem title={t('common.total')} right={inr(o.total_paise)} />
      </View>

      <View style={{ gap: space(2) }}>
        {o.status === 'DRAFT' && store?.can('orders.confirm') ? (
          <Button title={t('common.confirm')} onPress={() => act(() => transitionOrder(store!, id, 'CONFIRMED'))} />
        ) : null}
        {(o.status === 'CONFIRMED' || o.status === 'PENDING_PREPARATION') && store?.can('orders.edit') ? (
          <Button title={t('order.markPrepared')} variant="secondary" onPress={() => act(() => transitionOrder(store!, id, 'READY_FOR_DELIVERY'))} />
        ) : null}
        {ORDER_EDITABLE.includes(o.status) && store?.can('orders.cancel') ? (
          <Button title={t('order.cancel')} variant="danger" onPress={() => setCancelling(true)} />
        ) : null}
      </View>

      <H2>{t('order.timeline')}</H2>
      {events.map((e) => (
        <Small key={e.id}>
          {dateTime(e.created_at)} · {e.by_name ?? ''} · {e.action}
          {e.to_status ? ` → ${t(`order.${e.to_status}`)}` : ''}
          {e.reason ? ` (${e.reason})` : ''}
        </Small>
      ))}

      <PromptSheet
        visible={cancelling}
        title={t('order.cancel')}
        label={t('order.cancelReason')}
        onClose={() => setCancelling(false)}
        onSubmit={async (reason) => {
          setCancelling(false);
          await act(() => transitionOrder(store!, id, 'CANCELLED', reason));
        }}
      />
      <QtySheet
        visible={editIdx != null}
        title={editIdx != null ? lines[editIdx].product_name : ''}
        baseUnit={editIdx != null ? lines[editIdx].base_unit : 'g'}
        initialBase={editIdx != null ? lines[editIdx].qty_base : undefined}
        askRate
        rateUnit={editIdx != null ? lines[editIdx].rate_unit : undefined}
        initialRatePaise={editIdx != null ? lines[editIdx].rate_paise : undefined}
        onClose={() => setEditIdx(null)}
        onSubmit={async ({ qtyBase, ratePaise }) => {
          const next = lines.map((l, i) => ({
            itemId: l.id,
            variantId: l.variant_id,
            qtyBase: i === editIdx ? qtyBase : l.qty_base,
            ratePaise: i === editIdx ? (ratePaise ?? l.rate_paise) : l.rate_paise,
            rateUnit: l.rate_unit,
          }));
          setEditIdx(null);
          await act(() => editOrderLines(store!, id, next, 'Edited'));
        }}
      />
    </Screen>
  );
}
