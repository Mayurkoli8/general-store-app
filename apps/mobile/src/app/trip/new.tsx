import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { createTrip, createVehicle, deliverableByVillage, listLocations, listMembers, requiredForOrders } from '@mm/client-data';
import { Body, Button, Card, Chip, Chips, Field, H2, Label, PromptSheet, RowItem, Screen, Small, StaleBanner, attempt, useToast } from '../../components/ui';
import { useApp, useLocal } from '../../lib/AppContext';
import { inr, qty, todayDate } from '../../lib/format';
import { colors, space } from '../../lib/theme';

/**
 * Create a delivery trip (UX spec H2, PRD §12.1–12.3): pick villages → all deliverable orders
 * there are selected automatically → products required are aggregated live.
 */
export default function NewTrip() {
  const { t } = useTranslation();
  const router = useRouter();
  const toast = useToast();
  const { store, changed } = useApp();
  const [date, setDate] = useState(todayDate());
  const [vehicleId, setVehicleId] = useState<string | null>(null);
  const [driverId, setDriverId] = useState<string | null>(null);
  const [areaIds, setAreaIds] = useState<string[]>([]);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [addingVehicle, setAddingVehicle] = useState(false);

  const { data: villages } = useLocal((s) => deliverableByVillage(s));
  const { data: vehicles } = useLocal((s) => listLocations(s, 'VEHICLE'));
  const { data: members } = useLocal((s) => listMembers(s));
  useEffect(() => {
    if (!vehicleId && vehicles?.length) setVehicleId(vehicles[0].id);
  }, [vehicles]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedGroups = (villages ?? []).filter((v) => areaIds.includes(v.area_id ?? ''));
  const orderIds = useMemo(
    () => selectedGroups.flatMap((g) => g.orders.map((o) => o.id)).filter((id) => !excluded.has(id)),
    [selectedGroups, excluded], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const { data: required } = useLocal((s) => requiredForOrders(s, orderIds), [orderIds.join(',')]);
  const drivers = (members ?? []).filter((m) => m.status === 'ACTIVE' && (m.role_code === 'DELIVERY' || m.role_code === 'MANAGER' || m.role_code === 'OWNER'));

  const create = async () => {
    const res = await attempt(() => createTrip(store!, { tripDate: date, vehicleLocationId: vehicleId!, driverUserId: driverId, areaIds, orderIds }));
    if (res) {
      changed();
      toast(`${res.number} · ${t('common.savedOnPhone')}`);
      router.replace({ pathname: '/trip/[id]/load', params: { id: res.tripId } });
    }
  };

  return (
    <Screen footer={<Button title={`${t('trip.create')} (${orderIds.length})`} onPress={create} disabled={!vehicleId || orderIds.length === 0} />}>
      <StaleBanner />
      <Field label={t('trip.date')} value={date} onChangeText={setDate} />
      <Label>{t('trip.vehicle')}</Label>
      <Chips>
        {(vehicles ?? []).map((v) => (
          <Chip key={v.id} label={v.vehicle_number ? `${v.name} (${v.vehicle_number})` : v.name} selected={vehicleId === v.id} onPress={() => setVehicleId(v.id)} />
        ))}
        <Chip label={`+ ${t('trip.addVehicle')}`} onPress={() => setAddingVehicle(true)} />
      </Chips>
      <Label>{t('trip.driver')}</Label>
      <Chips>
        {drivers.map((m) => (
          <Chip key={m.user_id} label={m.display_name} selected={driverId === m.user_id} onPress={() => setDriverId(driverId === m.user_id ? null : m.user_id)} />
        ))}
      </Chips>

      <H2>{t('trip.villages')}</H2>
      <Chips>
        {(villages ?? []).map((v) => {
          const key = v.area_id ?? '';
          const on = areaIds.includes(key);
          return (
            <Chip
              key={key}
              label={`${v.area_name} · ${v.orders.length} · ${inr(v.totalPaise)}`}
              selected={on}
              onPress={() => setAreaIds(on ? areaIds.filter((a) => a !== key) : [...areaIds, key])}
            />
          );
        })}
      </Chips>

      {selectedGroups.map((g) => (
        <View key={g.area_id ?? ''}>
          <Label>{g.area_name}</Label>
          {g.orders.map((o) => {
            const off = excluded.has(o.id);
            return (
              <RowItem
                key={o.id}
                title={`${off ? '☐' : '☑'} ${o.shop_name}`}
                subtitle={`${o.number} · ${t(`order.${o.status}`)}`}
                right={inr(o.total_paise)}
                onPress={() => {
                  const next = new Set(excluded);
                  if (off) next.delete(o.id);
                  else next.add(o.id);
                  setExcluded(next);
                }}
              />
            );
          })}
        </View>
      ))}

      {required?.length ? (
        <Card>
          <H2 style={{ marginTop: 0 }}>{t('trip.required')}</H2>
          {required.map((r) => (
            <View key={r.variant_id} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: space(1) }}>
              <Body>{r.product_name}</Body>
              <Body bold color={r.inStore < r.required ? colors.danger : undefined}>
                {qty(r.required, r.base_unit)}
              </Body>
            </View>
          ))}
          <Small>
            {t('trip.inStore')}: {required.filter((r) => r.inStore < r.required).length} {t('trip.shortages').toLowerCase()}
          </Small>
        </Card>
      ) : null}

      <PromptSheet
        visible={addingVehicle}
        title={t('trip.addVehicle')}
        label={t('trip.vehicleName')}
        onClose={() => setAddingVehicle(false)}
        onSubmit={async (name) => {
          const id = await attempt(() => createVehicle(store!, name));
          setAddingVehicle(false);
          if (id) {
            setVehicleId(id);
            changed();
          }
        }}
      />
    </Screen>
  );
}
