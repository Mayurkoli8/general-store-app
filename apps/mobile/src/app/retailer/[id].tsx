import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { getRetailer, listOrders, partyLedger } from '@mm/client-data';
import { Body, Button, Card, Chip, Chips, Empty, Label, Loading, RowItem, Screen, Small } from '../../components/ui';
import { useApp, useLocal } from '../../lib/AppContext';
import { inr, shortDate } from '../../lib/format';
import { colors, space } from '../../lib/theme';

/** Retailer profile (UX spec F2): balance, orders and the running ledger. */
export default function RetailerDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const router = useRouter();
  const { store } = useApp();
  const [tab, setTab] = useState<'orders' | 'ledger'>('orders');
  const { data: r } = useLocal((s) => getRetailer(s, id), [id]);
  const { data: orders } = useLocal((s) => listOrders(s, { retailerId: id }), [id]);
  const { data: ledger } = useLocal((s) => (s.can('retailers.view_balance') ? partyLedger(s, 'RETAILER', id) : Promise.resolve([])), [id]);
  if (!r) return <Loading />;
  const showBal = store?.can('retailers.view_balance');

  return (
    <Screen>
      <Stack.Screen options={{ title: r.shop_name }} />
      <Card>
        <Body bold>{r.shop_name}</Body>
        <Small>{[r.owner_name, r.area_name, r.address].filter(Boolean).join(' · ')}</Small>
        {showBal ? (
          <>
            <Label>{t('retailer.balance')}</Label>
            <Text style={{ fontSize: 28, fontWeight: '800', color: r.balance_paise > 0 ? colors.danger : colors.success }}>{inr(r.balance_paise)}</Text>
          </>
        ) : null}
      </Card>
      <View style={{ flexDirection: 'row', gap: space(3) }}>
        {store?.can('orders.create') ? (
          <Button title={t('home.newOrder')} onPress={() => router.push({ pathname: '/order/new', params: { retailerId: id } })} style={{ flex: 1 }} />
        ) : null}
        {store?.can('payments.collect') ? (
          <Button
            title={t('payment.record')}
            variant="secondary"
            onPress={() => router.push({ pathname: '/payment', params: { partyId: id, partyType: 'RETAILER' } })}
            style={{ flex: 1 }}
          />
        ) : null}
      </View>
      {r.phone ? <Button title={`${t('retailer.call')} ${r.phone}`} variant="ghost" onPress={() => Linking.openURL(`tel:${r.phone}`)} /> : null}
      <Chips>
        <Chip label={t('retailer.orders')} selected={tab === 'orders'} onPress={() => setTab('orders')} />
        {showBal ? <Chip label={t('retailer.ledger')} selected={tab === 'ledger'} onPress={() => setTab('ledger')} /> : null}
      </Chips>
      {tab === 'orders' ? (
        <View>
          {(orders ?? []).length === 0 ? <Empty /> : null}
          {(orders ?? []).map((o) => (
            <RowItem
              key={o.id}
              title={`${o.number} · ${t(`order.${o.status}`)}`}
              subtitle={shortDate(o.order_date)}
              right={inr(o.total_paise)}
              onPress={() => router.push({ pathname: '/order/[id]', params: { id: o.id } })}
            />
          ))}
        </View>
      ) : (
        <View>
          {(ledger ?? []).length === 0 ? <Empty /> : null}
          {[...(ledger ?? [])].reverse().map(({ entry, balance }) => (
            <RowItem
              key={entry.id}
              title={entry.narration ?? entry.source_type}
              subtitle={shortDate(entry.occurred_at)}
              right={entry.debit_paise ? `+${inr(entry.debit_paise)}` : `−${inr(entry.credit_paise)}`}
              rightSub={inr(balance)}
            />
          ))}
        </View>
      )}
    </Screen>
  );
}
