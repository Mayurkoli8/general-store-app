import { useState } from 'react';
import { FlatList, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { listOrders } from '@mm/client-data';
import type { OrderStatus } from '@mm/core';
import { Button, Chip, Empty, RowItem, SearchBar } from '../../components/ui';
import { useApp, useLocal } from '../../lib/AppContext';
import { inr, shortDate } from '../../lib/format';
import { colors, space } from '../../lib/theme';

const SEGMENTS: { key: string; statuses: OrderStatus[] }[] = [
  { key: 'CONFIRMED', statuses: ['DRAFT', 'CONFIRMED', 'PENDING_PREPARATION'] },
  { key: 'READY_FOR_DELIVERY', statuses: ['READY_FOR_DELIVERY'] },
  { key: 'ASSIGNED_TO_DELIVERY', statuses: ['ASSIGNED_TO_DELIVERY'] },
  { key: 'DELIVERED', statuses: ['DELIVERED', 'PARTIALLY_DELIVERED', 'CANCELLED'] },
];

/** Orders by status (UX spec G1). 🟡 marks orders not yet uploaded. */
export default function Orders() {
  const { t } = useTranslation();
  const router = useRouter();
  const { store } = useApp();
  const [seg, setSeg] = useState(0);
  const [search, setSearch] = useState('');
  const { data } = useLocal((s) => listOrders(s, { statuses: SEGMENTS[seg].statuses, search }), [seg, search]);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ padding: space(4), gap: space(3) }}>
        <SearchBar value={search} onChangeText={setSearch} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(2) }}>
          {SEGMENTS.map((s, i) => (
            <Chip key={s.key} label={t(`order.${s.key}`)} selected={seg === i} onPress={() => setSeg(i)} />
          ))}
        </ScrollView>
      </View>
      <FlatList
        data={data ?? []}
        keyExtractor={(o) => o.id}
        ListEmptyComponent={<Empty />}
        renderItem={({ item: o }) => (
          <RowItem
            title={`${o.pending_sync > 0 ? '🟡 ' : ''}${o.shop_name}`}
            subtitle={[o.area_name, o.number, t(`order.${o.status}`), shortDate(o.order_date), o.rep_name].filter(Boolean).join(' · ')}
            right={inr(o.total_paise)}
            rightSub={`${o.items} ${t('common.qty')}`}
            onPress={() => router.push({ pathname: '/order/[id]', params: { id: o.id } })}
          />
        )}
      />
      {store?.can('orders.create') ? (
        <View style={{ padding: space(4) }}>
          <Button title={`+ ${t('order.new')}`} onPress={() => router.push('/order/new')} />
        </View>
      ) : null}
    </View>
  );
}
