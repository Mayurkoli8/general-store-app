import { Pressable, Text, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { getDashboard, listTrips } from '@mm/client-data';
import { Body, Card, H2, Loading, RowItem, Screen, Stat } from '../../components/ui';
import { useApp, useLocal } from '../../lib/AppContext';
import { dayStartIso, inr } from '../../lib/format';
import { colors, space } from '../../lib/theme';

function Tile({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => ({
        flexBasis: '47%',
        flexGrow: 1,
        minHeight: 84,
        borderRadius: 14,
        backgroundColor: pressed ? colors.primaryDark : colors.primary,
        alignItems: 'center',
        justifyContent: 'center',
        padding: space(3),
      })}
    >
      <Text style={{ color: '#fff', fontSize: 18, fontWeight: '700', textAlign: 'center' }}>{label}</Text>
    </Pressable>
  );
}

/** Role-specific home (UX spec B1–B3). Everything comes from the local database. */
export default function Home() {
  const { t } = useTranslation();
  const router = useRouter();
  const { store, session } = useApp();
  const { data: d } = useLocal((s) => getDashboard(s, dayStartIso()));
  const { data: trips } = useLocal((s) => (s.can('delivery.execute') ? listTrips(s, { statuses: ['PLANNED', 'LOADED', 'IN_PROGRESS'] }) : Promise.resolve([])));
  if (!store || !d) return <Loading />;
  const can = store.can.bind(store);
  const go = (href: Href) => () => router.push(href);

  const owner = can('dashboard.owner') || can('products.manage');
  const rep = !owner && can('orders.create');
  const driver = !owner && can('delivery.execute');

  const attention: [string, number, Href][] = [
    [t('home.negativeStock'), d.negativeStock, { pathname: '/stock', params: { filter: 'NEGATIVE' } }],
    [t('home.outOfStock'), d.outOfStock, { pathname: '/stock', params: { filter: 'OUT' } }],
    [t('home.lowStock'), d.lowStock, { pathname: '/stock', params: { filter: 'LOW' } }],
    [t('home.toPrepare'), d.ordersToPrepare, '/orders'],
    [t('home.ready'), d.ordersReady, '/orders'],
    [t('home.tripsActive'), d.tripsInProgress, '/delivery'],
    [t('sync.conflicts'), d.conflicts, '/sync'],
  ];

  return (
    <Screen>
      <Body bold>{t('home.hello', { name: session?.userName ?? '' })}</Body>

      {owner ? (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(3) }}>
            <Tile label={t('home.newSale')} onPress={go('/retail')} />
            <Tile label={t('home.newOrder')} onPress={go('/order/new')} />
            {can('purchases.manage') ? <Tile label={t('home.addPurchase')} onPress={go('/purchase/new')} /> : null}
            <Tile label={t('home.updateStock')} onPress={go('/stock')} />
            {can('delivery.plan') ? <Tile label={t('home.createDelivery')} onPress={go('/trip/new')} /> : null}
            <Tile label={t('home.pendingPayments')} onPress={go('/payments')} />
          </View>
          <H2>{t('common.today')}</H2>
          {/* Revenue and cash are always shown separately (PRD §16.5). */}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(3) }}>
            <Stat label={t('home.todayRetail')} value={inr(d.retailSalesTodayPaise)} />
            <Stat label={t('home.todayWholesale')} value={inr(d.wholesaleDeliveredTodayPaise)} />
            <Stat label={t('home.todayCash')} value={inr(d.cashCollectedTodayPaise)} tone="success" />
          </View>
          {attention.some(([, n]) => n > 0) ? <H2>{t('home.attention')}</H2> : null}
          <View>
            {attention
              .filter(([, n]) => n > 0)
              .map(([label, n, href]) => (
                <RowItem key={label} title={label} right={String(n)} onPress={go(href)} tone={label === t('home.lowStock') ? 'warn' : 'danger'} />
              ))}
          </View>
          {can('payments.view_all') || can('retailers.view_balance') ? (
            <Card onPress={go('/payments')}>
              <Text style={{ fontSize: 15, color: colors.muted }}>{t('home.outstanding')}</Text>
              <Text style={{ fontSize: 26, fontWeight: '800', color: colors.danger }}>{inr(d.outstandingPaise)}</Text>
            </Card>
          ) : null}
        </>
      ) : null}

      {rep ? (
        <>
          <Pressable
            onPress={go('/order/new')}
            style={{ minHeight: 120, borderRadius: 16, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ color: '#fff', fontSize: 26, fontWeight: '800' }}>{t('home.newOrder')}</Text>
          </Pressable>
          <View style={{ flexDirection: 'row', gap: space(3) }}>
            <Stat label={t('home.myOrdersToday')} value={String(d.myOrdersToday)} />
            <Stat label={t('common.total')} value={inr(d.myOrdersTodayPaise)} />
          </View>
          <RowItem title={t('retailer.title')} onPress={go('/retailers')} />
        </>
      ) : null}

      {driver ? (
        <>
          <H2>{t('home.myTrips')}</H2>
          {(trips ?? []).map((tr) => (
            <RowItem
              key={tr.id}
              title={`${tr.number} · ${tr.vehicle_name}`}
              subtitle={t(`trip.${tr.status}`)}
              right={`${tr.done}/${tr.bills}`}
              onPress={go({ pathname: '/trip/[id]', params: { id: tr.id } })}
            />
          ))}
          <Stat label={t('home.todayCash')} value={inr(d.cashCollectedTodayPaise)} tone="success" />
        </>
      ) : null}
    </Screen>
  );
}
