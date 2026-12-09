import { useEffect, useState } from 'react';
import { Linking, Share, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { finalizeDelivery, getBill, type DeliveryLineEntry, type PaymentMode } from '@mm/client-data';
import { lineTotal, type DeliveryOutcome, type RemainderAction } from '@mm/core';
import { Badge, Body, Button, Card, Chip, Chips, Field, H2, Label, Loading, PromptSheet, QtySheet, Screen, Small, attempt, useToast } from '../../components/ui';
import { useApp, useLocal } from '../../lib/AppContext';
import { inr, parseRupees, qty, shortDate } from '../../lib/format';
import { colors, space } from '../../lib/theme';

interface LineState {
  delivered: number;
  outcome?: DeliveryOutcome;
  remainder: RemainderAction;
  rate?: number;
  rateReason?: string;
}

const MODES: PaymentMode[] = ['CASH', 'UPI', 'CHEQUE', 'BANK'];

/**
 * Delivery bill at the shop (UX spec H6, PRD §12.5–12.8): adjust delivered quantities, mark items
 * not available / refused, change rates (with permission and reason), take payment, finalize.
 * The original order stays untouched; the final bill reflects what was actually delivered.
 */
export default function Bill() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const router = useRouter();
  const toast = useToast();
  const { store, changed, session } = useApp();
  const { data } = useLocal((s) => getBill(s, id), [id]);
  const [lines, setLines] = useState<Record<string, LineState>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [rateFor, setRateFor] = useState<{ item: string; ratePaise?: number } | null>(null);
  const [paid, setPaid] = useState('');
  const [mode, setMode] = useState<PaymentMode>('CASH');
  const [ref, setRef] = useState('');

  useEffect(() => {
    if (!data) return;
    setLines(Object.fromEntries(data.lines.map((l) => [l.order_item_id, { delivered: l.qty_base, remainder: 'BACKORDER' as RemainderAction }])));
  }, [data?.bill.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data || (Object.keys(lines).length === 0 && data.lines.length > 0)) return <Loading />;
  const { bill, previousBalance } = data;
  const final = !!bill.finalized_at;
  const canRate = store?.can('delivery.rate_change');

  const total = data.lines.reduce((a, l) => {
    if (final) return a + (l.line_total_paise ?? 0);
    const st = lines[l.order_item_id];
    return a + lineTotal(st.delivered, st.rate ?? l.rate_paise, l.rate_unit, l.base_unit);
  }, 0);
  const paise = parseRupees(paid) ?? 0;
  const editLine = data.lines.find((l) => l.order_item_id === editing);
  const set = (item: string, patch: Partial<LineState>) => setLines({ ...lines, [item]: { ...lines[item], ...patch } });

  const submit = async () => {
    const entries: DeliveryLineEntry[] = data.lines.map((l) => {
      const st = lines[l.order_item_id];
      return {
        orderItemId: l.order_item_id,
        deliveredQtyBase: st.delivered,
        outcome: st.outcome,
        remainderAction: st.remainder,
        finalRatePaise: st.rate,
        rateChangeReason: st.rateReason,
      };
    });
    const res = await attempt(() =>
      finalizeDelivery(store!, id, { lines: entries, payment: paise > 0 ? { amountPaise: paise, mode, referenceNo: ref || undefined } : null }),
    );
    if (res) {
      changed();
      toast(`${t('bill.finalized')} · ${inr(res.summary.totalPaise)}`);
      router.back();
    }
  };

  return (
    <Screen
      footer={
        final ? undefined : (
          <>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Body>{t('bill.newBalance')}</Body>
              <Body bold>{inr(previousBalance + total - paise)}</Body>
            </View>
            <Button title={`${t('bill.finalize')} · ${inr(total)}`} variant="success" onPress={submit} />
          </>
        )
      }
    >
      <Card>
        <Body bold>{bill.shop_name}</Body>
        <Small>{[bill.owner_name, bill.area_name, bill.address].filter(Boolean).join(' · ')}</Small>
        <Small>
          {bill.number} · {bill.order_number}
        </Small>
        {final ? <Badge label={t(`bill.${bill.status}`)} tone="success" /> : null}
        {final ? (
          <Button
            small
            variant="secondary"
            title={t('bill.share')}
            onPress={() =>
              void Share.share({
                message: [
                  `${session?.businessName ?? ''}`,
                  `${t('bill.title')} ${bill.number} · ${shortDate(bill.finalized_at)}`,
                  bill.shop_name,
                  '',
                  ...data.lines
                    .filter((l) => (l.delivered_qty_base ?? 0) > 0)
                    .map((l) => `${l.product_name}: ${qty(l.delivered_qty_base!, l.base_unit)} × ${inr(l.final_rate_paise ?? l.rate_paise)}/${l.rate_unit} = ${inr(l.line_total_paise ?? 0)}`),
                  '',
                  `${t('common.total')}: ${inr(bill.delivered_total_paise)}`,
                  `${t('bill.newBalance')}: ${inr(previousBalance)}`,
                ].join('\n'),
              })
            }
          />
        ) : null}
        {bill.phone ? <Button small variant="ghost" title={`${t('retailer.call')} ${bill.phone}`} onPress={() => Linking.openURL(`tel:${bill.phone}`)} /> : null}
      </Card>

      {data.lines.map((l) => {
        const st = lines[l.order_item_id];
        const delivered = final ? (l.delivered_qty_base ?? 0) : st.delivered;
        const rate = final ? (l.final_rate_paise ?? l.rate_paise) : (st.rate ?? l.rate_paise);
        const short = delivered < l.qty_base;
        return (
          <Card key={l.order_item_id} onPress={final ? undefined : () => setEditing(l.order_item_id)} style={short ? { borderColor: colors.warn, borderWidth: 2 } : undefined}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Body bold>{l.product_name}</Body>
              <Body bold>{inr(lineTotal(delivered, rate, l.rate_unit, l.base_unit))}</Body>
            </View>
            <Small>
              {t('bill.ordered')} {qty(l.qty_base, l.base_unit)} · {t('bill.delivered')} {qty(delivered, l.base_unit)}
            </Small>
            <Text style={{ fontSize: 15 }}>
              {rate !== l.rate_paise ? <Text style={{ textDecorationLine: 'line-through', color: colors.muted }}>{inr(l.rate_paise)} </Text> : null}
              {inr(rate)}/{l.rate_unit}
            </Text>
            {!final && short ? (
              <Chips>
                <Chip label={t('bill.backorder')} selected={st.remainder === 'BACKORDER'} onPress={() => set(l.order_item_id, { remainder: 'BACKORDER' })} />
                <Chip label={t('bill.cancelRest')} selected={st.remainder === 'CANCEL'} onPress={() => set(l.order_item_id, { remainder: 'CANCEL' })} />
              </Chips>
            ) : null}
          </Card>
        );
      })}

      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Label>{t('bill.previousBalance')}</Label>
        <Body>{inr(previousBalance - (final ? bill.delivered_total_paise : 0))}</Body>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <H2 style={{ marginTop: 0 }}>{t('common.total')}</H2>
        <H2 style={{ marginTop: 0 }}>{inr(final ? bill.delivered_total_paise : total)}</H2>
      </View>

      {!final && store?.can('payments.collect') ? (
        <Card>
          <Field label={`${t('bill.paymentReceived')} (₹)`} value={paid} onChangeText={setPaid} keyboardType="decimal-pad" />
          <Chips>
            <Chip label={inr(total)} onPress={() => setPaid(String(total / 100))} />
            {MODES.map((m) => (
              <Chip key={m} label={t(`payment.${m}`)} selected={mode === m} onPress={() => setMode(m)} />
            ))}
          </Chips>
          {mode !== 'CASH' ? <Field label={t('payment.reference')} value={ref} onChangeText={setRef} /> : null}
        </Card>
      ) : null}

      <QtySheet
        visible={editLine != null}
        title={editLine?.product_name ?? ''}
        baseUnit={editLine?.base_unit ?? 'g'}
        initialBase={editLine ? lines[editLine.order_item_id].delivered : undefined}
        maxBase={editLine?.qty_base}
        onClose={() => setEditing(null)}
        extraActions={[
          { label: t('bill.notAvailable'), onPress: () => (set(editing!, { delivered: 0, outcome: 'NOT_AVAILABLE' }), setEditing(null)) },
          { label: t('bill.refused'), onPress: () => (set(editing!, { delivered: 0, outcome: 'REFUSED' }), setEditing(null)) },
          ...(canRate ? [{ label: t('bill.changeRate'), onPress: () => (setRateFor({ item: editing! }), setEditing(null)) }] : []),
        ]}
        onSubmit={({ qtyBase }) => {
          set(editing!, { delivered: qtyBase, outcome: undefined });
          setEditing(null);
        }}
      />
      {/* Rate change: new rate first, then a required reason (PRD §12.7). */}
      <PromptSheet
        visible={rateFor != null && rateFor.ratePaise == null}
        title={t('bill.newRate')}
        label={`₹ / ${data.lines.find((l) => l.order_item_id === rateFor?.item)?.rate_unit ?? ''}`}
        keyboardType="decimal-pad"
        onClose={() => setRateFor(null)}
        onSubmit={(v) => {
          const p = parseRupees(v);
          if (p == null) return setRateFor(null);
          setRateFor({ item: rateFor!.item, ratePaise: p });
        }}
      />
      <PromptSheet
        visible={rateFor?.ratePaise != null}
        title={t('common.reason')}
        label={t('stock.reasonRequired')}
        onClose={() => setRateFor(null)}
        onSubmit={(reason) => {
          set(rateFor!.item, { rate: rateFor!.ratePaise, rateReason: reason });
          setRateFor(null);
        }}
      />
    </Screen>
  );
}
