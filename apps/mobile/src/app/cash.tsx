import { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { cashCollection } from '@mm/client-data';
import { Body, Card, Chip, Chips, Empty, H2, Label } from '../components/ui';
import { Screen } from '../components/ui';
import { useLocal } from '../lib/AppContext';
import { dayStartIso, inr } from '../lib/format';

/**
 * Cash collection (PRD §14.5): what each employee collected, by payment mode, so the owner
 * can reconcile the cash handed over at the end of the day.
 */
export default function Cash() {
  const { t } = useTranslation();
  const [daysBack, setDaysBack] = useState(0);
  const fromIso = dayStartIso(new Date(Date.now() - daysBack * 86400_000));
  const toIso = dayStartIso(new Date(Date.now() - (daysBack - 1) * 86400_000));
  const { data } = useLocal((s) => cashCollection(s, { fromIso, toIso }), [fromIso]);
  const people = Object.values(
    (data ?? []).reduce<Record<string, { name: string; rows: { mode: string; total: number; count: number }[]; total: number }>>((acc, r) => {
      const k = r.user_id ?? '?';
      acc[k] ??= { name: r.name ?? '—', rows: [], total: 0 };
      acc[k].rows.push({ mode: r.mode, total: r.total_paise, count: r.count });
      acc[k].total += r.total_paise;
      return acc;
    }, {}),
  );
  const grand = people.reduce((a, p) => a + p.total, 0);
  return (
    <Screen>
      <Chips>
        <Chip label={t('common.today')} selected={daysBack === 0} onPress={() => setDaysBack(0)} />
        <Chip label={t('common.yesterday')} selected={daysBack === 1} onPress={() => setDaysBack(1)} />
      </Chips>
      <H2>
        {t('common.total')}: {inr(grand)}
      </H2>
      {people.length === 0 ? <Empty /> : null}
      {people.map((p) => (
        <Card key={p.name}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Body bold>{p.name}</Body>
            <Body bold>{inr(p.total)}</Body>
          </View>
          {p.rows.map((r) => (
            <Label key={r.mode}>
              {t(`payment.${r.mode}`)}: {inr(r.total)} ({r.count})
            </Label>
          ))}
        </Card>
      ))}
    </Screen>
  );
}
