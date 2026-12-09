import { useState } from 'react';
import { SectionList, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { listRetailers } from '@mm/client-data';
import { Button, Empty, Label, RowItem, SearchBar } from '../../components/ui';
import { useApp, useLocal } from '../../lib/AppContext';
import { inr, shortDate } from '../../lib/format';
import { colors, space } from '../../lib/theme';

/** Retailers grouped by village (UX spec F1). Search by shop, owner, phone, village or code. */
export default function Retailers() {
  const { t } = useTranslation();
  const router = useRouter();
  const { store } = useApp();
  const [search, setSearch] = useState('');
  const { data } = useLocal((s) => listRetailers(s, { search }), [search]);
  const sections = Object.values(
    (data ?? []).reduce<Record<string, { title: string; data: NonNullable<typeof data> }>>((acc, r) => {
      const k = r.area_name ?? '—';
      (acc[k] ??= { title: k, data: [] }).data.push(r);
      return acc;
    }, {}),
  );
  const showBal = store?.can('retailers.view_balance');
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ padding: space(4) }}>
        <SearchBar value={search} onChangeText={setSearch} />
      </View>
      <SectionList
        sections={sections}
        keyExtractor={(r) => r.id}
        ListEmptyComponent={<Empty />}
        renderSectionHeader={({ section }) => (
          <View style={{ backgroundColor: colors.primarySoft, paddingHorizontal: space(4), paddingVertical: space(2) }}>
            <Label>{section.title}</Label>
          </View>
        )}
        renderItem={({ item: r }) => (
          <RowItem
            title={r.shop_name}
            subtitle={[r.owner_name, r.last_order_at ? shortDate(r.last_order_at) : null].filter(Boolean).join(' · ')}
            right={showBal && r.balance_paise ? inr(r.balance_paise) : null}
            tone={showBal && r.balance_paise > 0 ? 'warn' : undefined}
            onPress={() => router.push({ pathname: '/retailer/[id]', params: { id: r.id } })}
          />
        )}
      />
      {store?.can('retailers.manage') || store?.can('orders.create') ? (
        <View style={{ padding: space(4) }}>
          <Button title={`+ ${t('retailer.add')}`} onPress={() => router.push('/retailer/new')} />
        </View>
      ) : null}
    </View>
  );
}
