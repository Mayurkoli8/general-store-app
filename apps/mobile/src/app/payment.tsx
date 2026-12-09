import { useState } from 'react';
import { Text } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { getRetailer, partyBalancePaise, recordPayment, type PaymentMode } from '@mm/client-data';
import { Body, Button, Card, Chip, Chips, Field, Label, Loading, Screen, attempt, useToast } from '../components/ui';
import { useApp, useLocal } from '../lib/AppContext';
import { inr, parseRupees } from '../lib/format';
import { colors } from '../lib/theme';

const MODES: PaymentMode[] = ['CASH', 'UPI', 'CHEQUE', 'BANK', 'OTHER'];

/** Record a payment (UX spec I2). Payments are separate from bills (PRD rule 12). */
export default function RecordPayment() {
  const { partyId, partyType } = useLocalSearchParams<{ partyId: string; partyType: 'RETAILER' | 'SUPPLIER' }>();
  const { t } = useTranslation();
  const router = useRouter();
  const toast = useToast();
  const { store, changed } = useApp();
  const { data } = useLocal(
    async (s) => ({
      name: partyType === 'RETAILER' ? (await getRetailer(s, partyId))?.shop_name : (await s.getRow<{ name: string }>('suppliers', partyId))?.name,
      balance: await partyBalancePaise(s, partyType, partyId),
    }),
    [partyId],
  );
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState<PaymentMode>('CASH');
  const [ref, setRef] = useState('');
  const [note, setNote] = useState('');
  if (!data) return <Loading />;
  const paise = parseRupees(amount) ?? 0;

  const save = async () => {
    const ok = await attempt(() =>
      recordPayment(store!, {
        partyType,
        partyId,
        direction: partyType === 'RETAILER' ? 'IN' : 'OUT',
        amountPaise: paise,
        mode,
        referenceNo: ref || undefined,
        note: note || undefined,
      }),
    );
    if (ok) {
      changed();
      toast(`${inr(paise)} · ${t('common.savedOnPhone')}`);
      router.back();
    }
  };

  return (
    <Screen footer={<Button title={t('payment.record')} onPress={save} disabled={paise <= 0} />}>
      <Card>
        <Body bold>{data.name}</Body>
        <Label>{t('retailer.balance')}</Label>
        <Text style={{ fontSize: 26, fontWeight: '800', color: colors.danger }}>{inr(data.balance)}</Text>
      </Card>
      <Field label={`${t('common.amount')} (₹)`} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" autoFocus />
      <Label>{t('payment.mode')}</Label>
      <Chips>
        {MODES.map((m) => (
          <Chip key={m} label={t(`payment.${m}`)} selected={mode === m} onPress={() => setMode(m)} />
        ))}
      </Chips>
      {mode !== 'CASH' ? <Field label={t('payment.reference')} value={ref} onChangeText={setRef} /> : null}
      <Field label={t('common.notes')} value={note} onChangeText={setNote} />
      {paise > 0 ? <Label>{t('bill.newBalance')}: {inr(data.balance - paise)}</Label> : null}
    </Screen>
  );
}
