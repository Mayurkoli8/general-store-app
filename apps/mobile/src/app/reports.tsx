import { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { productSales, salesByDay } from '@mm/client-data';
import { Body, Card, Chip, Chips, H2, Label, RowItem, Screen, Small } from '../components/ui';
import { useApp, useLocal } from '../lib/AppContext';
import { dateTime, inr, qty, shortDate } from '../lib/format';
import { space } from '../lib/theme';

const RANGES = ['today', 'yesterday', 'week', 'month', 'lastMonth'] as const;
type Range = (typeof RANGES)[number];

function range(r: Range): [string, string] {
  const now = new Date();
  const d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const add = (d: Date, days: number) => new Date(d.getTime() + days * 86400_000);
  switch (r) {
    case 'today':
      return [d0.toISOString(), add(d0, 1).toISOString()];
    case 'yesterday':
      return [add(d0, -1).toISOString(), d0.toISOString()];
    case 'week':
      return [add(d0, -((d0.getDay() + 6) % 7)).toISOString(), add(d0, 1).toISOString()];
    case 'month':
      return [new Date(now.getFullYear(), now.getMonth(), 1).toISOString(), add(d0, 1).toISOString()];
    case 'lastMonth':
      return [new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString(), new Date(now.getFullYear(), now.getMonth(), 1).toISOString()];
  }
}


/**
 * Basic reports (PRD §16). Revenue and cash are separate columns. Every report states how fresh
 * the data is, because other phones may not have synced yet.
 */
export default function Reports() {
  const { t } = useTranslation();
  const { syncStatus } = useApp();
  const [r, setR] = useState<Range>('today');
  const [from, to] = range(r);
  const { data: days } = useLocal((s) => salesByDay(s, from, to), [from, to]);
  const { data: products } = useLocal((s) => productSales(s, from, to), [from, to]);
  const totals = (days ?? []).reduce((a, d) => ({ retail: a.retail + d.retail_paise, wholesale: a.wholesale + d.wholesale_paise, cash: a.cash + d.collected_paise }), {
    retail: 0,
    wholesale: 0,
    cash: 0,
  });

  return (
    <Screen>
      <Chips>
        {RANGES.map((x) => (
          <Chip key={x} label={t(`common.${x}`)} selected={r === x} onPress={() => setR(x)} />
        ))}
      </Chips>
      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Label>{t('reports.retail')}</Label>
          <Body bold>{inr(totals.retail)}</Body>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Label>{t('reports.wholesale')}</Label>
          <Body bold>{inr(totals.wholesale)}</Body>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Label>{t('reports.cash')}</Label>
          <Body bold>{inr(totals.cash)}</Body>
        </View>
      </Card>
      <H2>{t('reports.sales')}</H2>
      {(days ?? []).map((d) => (
        <RowItem key={d.day} title={shortDate(d.day)} subtitle={`${t('reports.retail')} ${inr(d.retail_paise)} · ${t('reports.wholesale')} ${inr(d.wholesale_paise)}`} right={inr(d.collected_paise)} rightSub={t('reports.cash')} />
      ))}
      <H2>{t('reports.products')}</H2>
      {(products ?? []).map((p) => (
        <RowItem
          key={p.variant_id}
          title={p.product_name}
          subtitle={`${t('reports.retail')} ${qty(p.retail_qty, p.base_unit)} · ${t('reports.wholesale')} ${qty(p.wholesale_qty, p.base_unit)}`}
        />
      ))}
      <View style={{ height: space(2) }} />
      <Small>{t('reports.note', { time: syncStatus?.lastSyncAt ? dateTime(syncStatus.lastSyncAt) : t('sync.never'), count: syncStatus?.pending ?? 0 })}</Small>
    </Screen>
  );
}
