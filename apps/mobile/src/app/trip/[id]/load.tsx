import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { confirmLoading, loadingSheet } from '@mm/client-data';
import { computeLoadingSheet, loadAll, shortages } from '@mm/core';
import { Badge, Body, Button, Card, H2, Loading, QtySheet, RowItem, Screen, Small, StaleBanner, attempt, useToast } from '../../../components/ui';
import { useApp, useLocal } from '../../../lib/AppContext';
import { qty } from '../../../lib/format';
import { colors, space } from '../../../lib/theme';

type Loaded = Record<string, { qty: number; unavailable?: boolean }>;

/**
 * Loading sheet (UX spec H4, PRD §12.3–12.4): required vs in-store vs loaded.
 * Confirming moves stock Store → Vehicle. Shortages must be acknowledged first.
 */
export default function LoadTrip() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const router = useRouter();
  const toast = useToast();
  const { store, changed } = useApp();
  const { data } = useLocal((s) => loadingSheet(s, id), [id]);
  const [loaded, setLoaded] = useState<Loaded>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [ack, setAck] = useState(false);
  useEffect(() => setAck(false), [loaded]);
  if (!data) return <Loading />;
  if (data.trip.status !== 'PLANNED') {
    return (
      <Screen>
        <Body>{t('trip.LOADED')} ✓</Body>
        <Button title={t('trip.run')} onPress={() => router.replace({ pathname: '/trip/[id]', params: { id } })} />
      </Screen>
    );
  }
  const rows = data.rows.map((r) => {
    const calc = computeLoadingSheet([{ variant_id: r.variant_id, qty_base: r.required }], { [r.variant_id]: r.inStore }, loaded)[0];
    return { ...r, ...calc };
  });
  const short = shortages(rows);
  const editRow = rows.find((r) => r.variant_id === editing);

  const confirm = async () => {
    const res = await attempt(() => confirmLoading(store!, id, loaded, ack));
    if (res) {
      changed();
      toast(t('trip.LOADED') + ' ✓');
      router.replace({ pathname: '/trip/[id]', params: { id } });
    }
  };

  return (
    <Screen
      footer={
        short.length > 0 && !ack ? (
          <Button title={`${t('trip.acknowledge')} (${short.length})`} variant="danger" onPress={() => setAck(true)} />
        ) : (
          <Button title={t('trip.confirmLoading')} onPress={confirm} />
        )
      }
    >
      <StaleBanner />
      <Button title={t('trip.markAll')} variant="secondary" onPress={() => setLoaded(loadAll(rows))} />
      <View>
        {rows.map((r) => (
          <RowItem
            key={r.variant_id}
            title={`${r.unavailable ? '⛔' : r.shortage > 0 ? '⚠️' : '✅'} ${r.product_name}`}
            subtitle={`${t('trip.required_short')} ${qty(r.required, r.base_unit)} · ${t('trip.inStore')} ${qty(r.inStore, r.base_unit)}`}
            right={r.unavailable ? t('trip.unavailable') : qty(r.loaded, r.base_unit)}
            rightSub={r.remaining > 0 ? `${t('trip.remaining')} ${qty(r.remaining, r.base_unit)}` : undefined}
            tone={r.unavailable || r.inStore < r.required ? 'danger' : r.shortage > 0 ? 'warn' : 'success'}
            onPress={() => setEditing(r.variant_id)}
          />
        ))}
      </View>
      {short.length > 0 ? (
        <Card style={{ backgroundColor: colors.dangerSoft }}>
          <H2 style={{ marginTop: 0, color: colors.danger }}>{t('trip.shortages')}</H2>
          {short.map((r) => (
            <Small key={r.variant_id} color={colors.danger}>
              {data.rows.find((x) => x.variant_id === r.variant_id)?.product_name}: {qty(r.shortage, data.rows.find((x) => x.variant_id === r.variant_id)!.base_unit)}
            </Small>
          ))}
          {ack ? <Badge label="✓" tone="success" /> : null}
        </Card>
      ) : null}
      <QtySheet
        visible={editRow != null}
        title={editRow?.product_name ?? ''}
        baseUnit={editRow?.base_unit ?? 'g'}
        initialBase={editRow ? editRow.loaded || Math.min(editRow.required, Math.max(0, editRow.inStore)) : undefined}
        maxBase={editRow?.required}
        onClose={() => setEditing(null)}
        extraActions={[
          {
            label: t('trip.unavailable'),
            onPress: () => {
              setLoaded({ ...loaded, [editing!]: { qty: 0, unavailable: true } });
              setEditing(null);
            },
          },
        ]}
        onSubmit={({ qtyBase }) => {
          setLoaded({ ...loaded, [editing!]: { qty: qtyBase } });
          setEditing(null);
        }}
      />
      <View style={{ height: space(4) }} />
    </Screen>
  );
}
