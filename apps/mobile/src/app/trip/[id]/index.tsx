import { useState } from 'react';
import { View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { tripBills, tripSummary, vehicleStock } from '@mm/client-data';
import { Badge, Body, Button, Card, Chip, Chips, H2, Label, Loading, RowItem, Screen, Small, Stat } from '../../../components/ui';
import { useApp, useLocal } from '../../../lib/AppContext';
import { inr, qty, shortDate } from '../../../lib/format';
import { space } from '../../../lib/theme';

/** Trip run (UX spec H3 + H5): bills grouped by village, vehicle stock, cash collected. */
export default function TripRun() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const router = useRouter();
  const { store } = useApp();
  const [view, setView] = useState<'bills' | 'stock'>('bills');
  const { data: trip } = useLocal((s) => s.getRow<{ number: string; status: string; trip_date: string }>('delivery_trips', id), [id]);
  const { data: bills } = useLocal((s) => tripBills(s, id), [id]);
  const { data: summary } = useLocal((s) => tripSummary(s, id), [id]);
  const { data: vstock } = useLocal((s) => vehicleStock(s, id), [id]);
  if (!trip || !bills || !summary) return <Loading />;

  const byVillage = bills.reduce<Record<string, typeof bills>>((acc, b) => {
    (acc[b.area_name ?? '—'] ??= []).push(b);
    return acc;
  }, {});
  const tone = { PENDING: undefined, DELIVERED: 'success', PARTIAL: 'warn', NOT_DELIVERED: 'danger' } as const;
  const active = trip.status === 'LOADED' || trip.status === 'IN_PROGRESS';

  return (
    <Screen>
      <Stack.Screen options={{ title: trip.number }} />
      <View style={{ flexDirection: 'row', gap: space(2), alignItems: 'center' }}>
        <Badge label={t(`trip.${trip.status}`)} tone="info" />
        <Small>{shortDate(trip.trip_date)}</Small>
      </View>
      {trip.status === 'PLANNED' ? <Button title={t('trip.loading')} onPress={() => router.push({ pathname: '/trip/[id]/load', params: { id } })} /> : null}
      <View style={{ flexDirection: 'row', gap: space(3) }}>
        <Stat label={t('trip.deliveredCount')} value={`${summary.delivered + summary.partial}/${summary.assigned}`} />
        <Stat label={t('trip.collected')} value={inr(summary.collectedPaise)} tone="success" />
      </View>
      <Chips>
        <Chip label={t('trip.run')} selected={view === 'bills'} onPress={() => setView('bills')} />
        <Chip label={t('trip.vehicleStock')} selected={view === 'stock'} onPress={() => setView('stock')} />
      </Chips>

      {view === 'bills'
        ? Object.entries(byVillage).map(([village, list]) => (
            <View key={village}>
              <H2>
                {village} · {list.length} · {inr(list.reduce((a, b) => a + b.order_total_paise, 0))}
              </H2>
              {list.map((b) => (
                <RowItem
                  key={b.id}
                  title={b.shop_name}
                  subtitle={`${b.number} · ${t(`bill.${b.status}`)}`}
                  right={inr(b.status === 'PENDING' ? b.order_total_paise : b.delivered_total_paise)}
                  rightSub={b.collected_paise ? `${t('trip.collected')} ${inr(b.collected_paise)}` : undefined}
                  tone={tone[b.status as keyof typeof tone]}
                  onPress={trip.status === 'PLANNED' ? undefined : () => router.push({ pathname: '/bill/[id]', params: { id: b.id } })}
                />
              ))}
            </View>
          ))
        : (
          <Card>
            {(vstock ?? []).length === 0 ? <Label>—</Label> : null}
            {(vstock ?? []).map((r) => (
              <View key={r.variant_id} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Body>{r.product_name}</Body>
                <Body bold>{qty(r.qty, r.base_unit)}</Body>
              </View>
            ))}
          </Card>
        )}

      {active && (store?.can('delivery.execute') || store?.can('delivery.plan')) ? (
        <Button title={t('trip.close')} variant="secondary" onPress={() => router.push({ pathname: '/trip/[id]/close', params: { id } })} />
      ) : null}
    </Screen>
  );
}
