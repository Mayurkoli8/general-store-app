import { useState } from 'react';
import { View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { receivePurchase } from '@mm/client-data';
import type { BaseUnit } from '@mm/core';
import { Badge, Body, Button, Card, H2, Loading, QtySheet, RowItem, Screen, Small, ok, useToast } from '../../components/ui';
import { useApp, useLocal } from '../../lib/AppContext';
import { inr, qty, shortDate } from '../../lib/format';

/**
 * Purchase detail with goods receipt (PRD §8.3): receive everything, or enter what actually arrived
 * per line (partial receipt). Only received quantities increase stock.
 */
export default function PurchaseDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const toast = useToast();
  const { store, changed } = useApp();
  const [received, setReceived] = useState<Record<string, number>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const { data } = useLocal(
    async (s) => {
      const p = await s.db.get<{ number: string; status: string; invoice_no: string | null; purchase_date: string; total_paise: number; supplier_name: string }>(
        `SELECT p.number, p.status, p.invoice_no, p.purchase_date, p.total_paise, s.name AS supplier_name FROM purchases p JOIN suppliers s ON s.id = p.supplier_id WHERE p.id = ?`,
        [id],
      );
      const lines = await s.db.all<{ id: string; product_name: string; base_unit: BaseUnit; qty_base: number; received_qty_base: number; rate_paise: number; rate_unit: string; line_total_paise: number }>(
        `SELECT i.id, pr.name AS product_name, v.base_unit, i.qty_base, i.received_qty_base, i.rate_paise, i.rate_unit, i.line_total_paise
           FROM purchase_items i JOIN product_variants v ON v.id = i.variant_id JOIN products pr ON pr.id = v.product_id WHERE i.purchase_id = ?`,
        [id],
      );
      return { p, lines };
    },
    [id],
  );
  if (!data?.p) return <Loading />;
  const { p, lines } = data;
  const open = p.status !== 'RECEIVED' && p.status !== 'CANCELLED';
  const editLine = lines.find((l) => l.id === editing);

  const receive = async (what: 'ALL' | Record<string, number>) => {
    if (await ok(() => receivePurchase(store!, id, what))) {
      changed();
      setReceived({});
      toast(t('purchase.received') + ' ✓');
    }
  };

  return (
    <Screen
      footer={
        open && store?.can('purchases.manage') ? (
          <>
            <Button title={t('purchase.receiveAll')} onPress={() => receive('ALL')} />
            {Object.keys(received).length ? <Button variant="secondary" title={t('purchase.receiveEntered')} onPress={() => receive(received)} /> : null}
          </>
        ) : undefined
      }
    >
      <Stack.Screen options={{ title: p.number }} />
      <Card>
        <Body bold>{p.supplier_name}</Body>
        <Small>
          {p.invoice_no ?? '—'} · {shortDate(p.purchase_date)}
        </Small>
        <Badge label={p.status} tone={p.status === 'RECEIVED' ? 'success' : 'warn'} />
      </Card>
      <H2>{t('order.addProducts')}</H2>
      <View>
        {lines.map((l) => {
          const pending = l.qty_base - l.received_qty_base;
          return (
            <RowItem
              key={l.id}
              title={l.product_name}
              subtitle={`${qty(l.qty_base, l.base_unit)} × ${inr(l.rate_paise)}/${l.rate_unit} · ${t('purchase.receivedSoFar')} ${qty(l.received_qty_base, l.base_unit)}${
                received[l.id] != null ? ` · +${qty(received[l.id], l.base_unit)}` : ''
              }`}
              right={inr(l.line_total_paise)}
              tone={pending === 0 ? 'success' : undefined}
              onPress={open && pending > 0 ? () => setEditing(l.id) : undefined}
            />
          );
        })}
        <RowItem title={t('common.total')} right={inr(p.total_paise)} />
      </View>
      <QtySheet
        visible={editLine != null}
        title={editLine?.product_name ?? ''}
        baseUnit={editLine?.base_unit ?? 'g'}
        maxBase={editLine ? editLine.qty_base - editLine.received_qty_base : undefined}
        onClose={() => setEditing(null)}
        onSubmit={({ qtyBase }) => {
          setReceived({ ...received, [editing!]: qtyBase });
          setEditing(null);
        }}
      />
    </Screen>
  );
}
