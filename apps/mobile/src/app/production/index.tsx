import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { listBatches, listRecipes } from '@mm/client-data';
import { Button, Empty, H2, RowItem, Screen } from '../../components/ui';
import { useLocal } from '../../lib/AppContext';
import { dateTime, inr, qty } from '../../lib/format';

/** In-house production (UX spec J): recent batches and recipes. */
export default function Production() {
  const { t } = useTranslation();
  const router = useRouter();
  const { data: batches } = useLocal((s) => listBatches(s));
  const { data: recipes } = useLocal((s) => listRecipes(s));
  return (
    <Screen footer={<Button title={`+ ${t('production.newBatch')}`} onPress={() => router.push('/production/new')} />}>
      <H2 style={{ marginTop: 0 }}>{t('production.batches')}</H2>
      {(batches ?? []).length === 0 ? <Empty /> : null}
      {(batches ?? []).map((b) => (
        <RowItem
          key={b.id}
          title={`${b.product_name} · ${qty(b.actual_output_base, b.base_unit)}`}
          subtitle={[b.number, b.batch_no, dateTime(b.produced_at), b.wastage_base ? `${t('production.wastage')} ${qty(b.wastage_base, b.base_unit)}` : null]
            .filter(Boolean)
            .join(' · ')}
          right={b.cost_paise ? inr(b.cost_paise) : null}
          rightSub={b.cost_paise ? t('production.cost') : null}
        />
      ))}
      <H2>{t('production.recipes')}</H2>
      {(recipes ?? []).map((r) => (
        <RowItem
          key={r.id}
          title={r.name}
          subtitle={`${qty(r.output_qty_base, r.output_unit)} ← ${r.lines.map((l) => `${l.name} ${qty(l.qty_base, l.base_unit)}`).join(', ')}`}
          onPress={() => router.push({ pathname: '/production/new', params: { recipeId: r.id } })}
        />
      ))}
      <Button variant="secondary" title={`+ ${t('production.newRecipe')}`} onPress={() => router.push('/production/recipe')} />
    </Screen>
  );
}
