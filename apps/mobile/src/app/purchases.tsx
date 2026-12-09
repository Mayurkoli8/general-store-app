import { useState } from 'react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { listPurchases, partyBalancePaise, paymentStatus } from '@mm/client-data';
import { Body, Button, Card, Chip, Chips, Empty, RowItem, Screen } from '../components/ui';
import { useApp, useLocal } from '../lib/AppContext';
import { inr, shortDate } from '../lib/format';
import { colors } from '../lib/theme';

const STATUSES = ['', 'DRAFT', 'PARTIALLY_RECEIVED', 'RECEIVED'] as const;

/** Purchase history (UX spec E1) with supplier / status filters; optionally for one supplier. */
export default function Purchases() {
  const { supplierId, name } = useLocalSearchParams<{ supplierId?: string; name?: string }>();
  const { t } = useTranslation();
  const router = useRouter();
  const { store } = useApp();
  const [status, setStatus] = useState<(typeof STATUSES)[number]>('');
  const { data } = useLocal((s) => listPurchases(s, { supplierId, status: status || undefined }), [supplierId, status]);
  const { data: balance } = useLocal((s) => (supplierId ? partyBalancePaise(s, 'SUPPLIER', supplierId) : Promise.resolve(null)), [supplierId]);
  const label = (st: string) => ({ '': t('common.all'), DRAFT: t('purchase.draft'), PARTIALLY_RECEIVED: t('purchase.partial'), RECEIVED: t('purchase.received') })[st] ?? st;

  return (
    <Screen footer={store?.can('purchases.manage') ? <Button title={`+ ${t('purchase.new')}`} onPress={() => router.push('/purchase/new')} /> : undefined}>
      <Stack.Screen options={{ title: name ?? t('more.purchases') }} />
      {supplierId && balance != null ? (
        <Card>
          <Body>{t('retailer.balance')}</Body>
          <Body bold color={balance > 0 ? colors.danger : colors.success}>
            {inr(balance)}
          </Body>
          <Button
            small
            variant="secondary"
            title={t('payment.record')}
            onPress={() => router.push({ pathname: '/payment', params: { partyId: supplierId, partyType: 'SUPPLIER' } })}
          />
        </Card>
      ) : null}
      <Chips>
        {STATUSES.map((s) => (
          <Chip key={s} label={label(s)} selected={status === s} onPress={() => setStatus(s)} />
        ))}
      </Chips>
      {(data ?? []).length === 0 ? <Empty /> : null}
      {(data ?? []).map((p) => {
        const pay = paymentStatus(p.total_paise, p.paid_paise);
        return (
          <RowItem
            key={p.id}
            title={`${p.supplier_name}${p.invoice_no ? ' · ' + p.invoice_no : ''}`}
            subtitle={`${p.number} · ${shortDate(p.purchase_date)} · ${label(p.status)} · ${t(`purchase.pay_${pay}`)}`}
            right={inr(p.total_paise)}
            tone={p.status === 'DRAFT' ? 'warn' : pay === 'UNPAID' ? 'danger' : undefined}
            onPress={() => router.push({ pathname: '/purchase/[id]', params: { id: p.id } })}
          />
        );
      })}
    </Screen>
  );
}
