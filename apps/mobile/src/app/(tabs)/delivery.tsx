import { useState } from 'react';
import { FlatList, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { listTrips } from '@mm/client-data';
import type { TripStatus } from '@mm/core';
import { Button, Chip, Chips, Empty, RowItem } from '../../components/ui';
import { useApp, useLocal } from '../../lib/AppContext';
import { inr, shortDate } from '../../lib/format';
import { colors, space } from '../../lib/theme';

const GROUPS: TripStatus[][] = [['PLANNED', 'LOADED', 'IN_PROGRESS'], ['CLOSED', 'CANCELLED']];

/** Delivery trips (UX spec H1). Drivers see only trips assigned to them. */
export default function Delivery() {
  const { t } = useTranslation();
  const router = useRouter();
  const { store } = useApp();
  const [g, setG] = useState(0);
  const { data } = useLocal((s) => listTrips(s, { statuses: GROUPS[g] }), [g]);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ padding: space(4) }}>
        <Chips>
          <Chip label={t('trip.IN_PROGRESS')} selected={g === 0} onPress={() => setG(0)} />
          <Chip label={t('trip.CLOSED')} selected={g === 1} onPress={() => setG(1)} />
        </Chips>
      </View>
      <FlatList
        data={data ?? []}
        keyExtractor={(x) => x.id}
        ListEmptyComponent={<Empty />}
        renderItem={({ item: tr }) => (
          <RowItem
            title={`${tr.number} · ${tr.vehicle_name}`}
            subtitle={[shortDate(tr.trip_date), t(`trip.${tr.status}`), tr.driver_name].filter(Boolean).join(' · ')}
            right={`${tr.done}/${tr.bills}`}
            rightSub={inr(tr.total_paise)}
            onPress={() => router.push({ pathname: '/trip/[id]', params: { id: tr.id } })}
          />
        )}
      />
      {store?.can('delivery.plan') ? (
        <View style={{ padding: space(4) }}>
          <Button title={`+ ${t('trip.new')}`} onPress={() => router.push('/trip/new')} />
        </View>
      ) : null}
    </View>
  );
}
