import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { closeTrip, tripSummary } from '@mm/client-data';
import { Body, Button, Card, H2, Label, Loading, QtySheet, RowItem, Screen, Small, Stat, ok, useToast } from '../../../components/ui';
import { useApp, useLocal } from '../../../lib/AppContext';
import { inr, qty } from '../../../lib/format';
import { space } from '../../../lib/theme';

/**
 * Close trip (UX spec H7, PRD §12.9): summary, cash by mode, and remaining vehicle stock,
 * which is transferred back to the store. Undelivered orders return to the delivery queue.
 */
export default function CloseTrip() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const router = useRouter();
  const toast = useToast();
  const { store, changed } = useApp();
  const { data: s } = useLocal((st) => tripSummary(st, id), [id]);
  /** Quantity the store confirms it got back, per product. Default: everything left in the vehicle. */
  const [returned, setReturned] = useState<Record<string, number>>({});
  const [editing, setEditing] = useState<string | null>(null);
  if (!s) return <Loading />;

  const close = async () => {
    const confirmed = Object.fromEntries(s.remaining.map((r) => [r.variant_id, returned[r.variant_id] ?? r.qty]));
    if (await ok(() => closeTrip(store!, id, confirmed))) {
      changed();
      toast(t('trip.CLOSED') + ' ✓');
      router.dismissTo('/delivery');
    }
  };

  return (
    <Screen footer={<Button title={t('trip.closeConfirm')} onPress={close} />}>
      <H2 style={{ marginTop: 0 }}>{t('trip.summary')}</H2>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(3) }}>
        <Stat label={t('trip.assigned')} value={String(s.assigned)} />
        <Stat label={t('trip.deliveredCount')} value={String(s.delivered)} tone="success" />
        <Stat label={t('trip.partialCount')} value={String(s.partial)} />
        <Stat label={t('trip.undeliveredCount')} value={String(s.undelivered)} tone={s.undelivered ? 'danger' : undefined} />
      </View>
      <Card>
        <Label>{t('home.todayWholesale')}</Label>
        <Body bold>{inr(s.deliveredValuePaise)}</Body>
        <Label>{t('trip.collected')}</Label>
        {s.collectedByMode.map((m) => (
          <Body key={m.mode}>
            {t(`payment.${m.mode}`)}: {inr(m.total)}
          </Body>
        ))}
        <Body bold>{inr(s.collectedPaise)}</Body>
        <Label>{t('home.outstanding')}</Label>
        <Body>{inr(s.pendingBalancePaise)}</Body>
      </Card>
      <H2>{t('trip.vehicleStock')}</H2>
      {s.remaining.length === 0 ? <Label>—</Label> : <Small>{t('trip.returnHint')}</Small>}
      <View>
        {s.remaining.map((r) => {
          const back = returned[r.variant_id] ?? r.qty;
          return (
            <RowItem
              key={r.variant_id}
              title={r.product_name}
              subtitle={`${t('trip.vehicleStock')}: ${qty(r.qty, r.base_unit)}`}
              right={qty(back, r.base_unit)}
              rightSub={t('trip.returned')}
              tone={back < r.qty ? 'danger' : 'success'}
              onPress={() => setEditing(r.variant_id)}
            />
          );
        })}
      </View>
      <QtySheet
        visible={editing != null}
        title={s.remaining.find((r) => r.variant_id === editing)?.product_name ?? ''}
        baseUnit={s.remaining.find((r) => r.variant_id === editing)?.base_unit ?? 'g'}
        maxBase={s.remaining.find((r) => r.variant_id === editing)?.qty}
        onClose={() => setEditing(null)}
        extraActions={[{ label: '0', onPress: () => (setReturned({ ...returned, [editing!]: 0 }), setEditing(null)) }]}
        onSubmit={({ qtyBase }) => {
          setReturned({ ...returned, [editing!]: qtyBase });
          setEditing(null);
        }}
      />
    </Screen>
  );
}
