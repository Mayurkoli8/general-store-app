import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { listRetailSales, reverseRetailSale } from '@mm/client-data';
import { Chip, Chips, Empty, PromptSheet, RowItem, Screen, ok, useToast } from '../components/ui';
import { useApp, useLocal } from '../lib/AppContext';
import { dateTime, dayStartIso, inr } from '../lib/format';

/** Retail sales by day (UX spec D3). Mistakes are reversed with a reason, never deleted. */
export default function RetailHistory() {
  const { t } = useTranslation();
  const toast = useToast();
  const { store, changed } = useApp();
  const [daysBack, setDaysBack] = useState(0);
  const [reversing, setReversing] = useState<string | null>(null);
  const from = dayStartIso(new Date(Date.now() - daysBack * 86400_000));
  const to = dayStartIso(new Date(Date.now() - (daysBack - 1) * 86400_000));
  const { data } = useLocal((s) => listRetailSales(s, from, to), [from]);
  const reversed = new Set((data ?? []).map((s) => s.reverses_id).filter(Boolean));
  return (
    <Screen>
      <Chips>
        <Chip label={t('common.today')} selected={daysBack === 0} onPress={() => setDaysBack(0)} />
        <Chip label={t('common.yesterday')} selected={daysBack === 1} onPress={() => setDaysBack(1)} />
      </Chips>
      {(data ?? []).length === 0 ? <Empty /> : null}
      {(data ?? []).map((s) => (
        <RowItem
          key={s.id}
          title={`${s.number}${s.reverses_id ? ' ↩' : ''}`}
          subtitle={`${dateTime(s.sold_at)} · ${s.items} · ${s.mode === 'BILL' ? t('common.billMode') : t('retail.title')}${reversed.has(s.id) ? ' · ' + t('retail.reversed') : ''}`}
          right={s.mode === 'BILL' ? inr(s.total_paise) : null}
          tone={s.reverses_id || reversed.has(s.id) ? 'danger' : undefined}
          onPress={store?.can('retail.reverse') && !s.reverses_id && !reversed.has(s.id) ? () => setReversing(s.id) : undefined}
        />
      ))}
      <PromptSheet
        visible={reversing != null}
        title={t('retail.reverse')}
        label={t('stock.reasonRequired')}
        onClose={() => setReversing(null)}
        onSubmit={async (reason) => {
          const id = reversing!;
          setReversing(null);
          if (await ok(() => reverseRetailSale(store!, id, reason))) {
            changed();
            toast(t('retail.reversed'));
          }
        }}
      />
    </Screen>
  );
}
