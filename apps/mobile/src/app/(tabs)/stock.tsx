import { useEffect, useState } from 'react';
import { FlatList, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { listStock } from '@mm/client-data';
import { Button, Chip, Chips, Empty, RowItem, SearchBar, StaleBanner } from '../../components/ui';
import { useApp, useLocal } from '../../lib/AppContext';
import { productName, qty } from '../../lib/format';
import { colors, space } from '../../lib/theme';

type Filter = 'ALL' | 'LOW' | 'OUT' | 'NEGATIVE';

/** Stock list (UX spec C1): search by name, Marathi name, SKU or barcode; filter by level. */
export default function Stock() {
  const { t } = useTranslation();
  const router = useRouter();
  const params = useLocalSearchParams<{ filter?: Filter }>();
  const { store } = useApp();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>(params.filter ?? 'ALL');
  useEffect(() => {
    if (params.filter) setFilter(params.filter);
  }, [params.filter]);
  const { data } = useLocal((s) => listStock(s, { search, filter }), [search, filter]);
  const tone = { OK: 'success', LOW: 'warn', OUT: 'danger', NEGATIVE: 'danger' } as const;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ padding: space(4), gap: space(3) }}>
        <StaleBanner />
        <SearchBar value={search} onChangeText={setSearch} />
        <Chips>
          {(['ALL', 'LOW', 'OUT', 'NEGATIVE'] as Filter[]).map((f) => (
            <Chip
              key={f}
              label={f === 'ALL' ? t('common.all') : t(`stock.${f.toLowerCase()}`)}
              selected={filter === f}
              tone={f === 'ALL' ? undefined : f === 'LOW' ? 'warn' : 'danger'}
              onPress={() => setFilter(f)}
            />
          ))}
        </Chips>
      </View>
      <FlatList
        data={data ?? []}
        keyExtractor={(r) => r.variant_id}
        ListEmptyComponent={<Empty />}
        renderItem={({ item: r }) => (
          <RowItem
            title={productName(r.product_name, r.name_local)}
            subtitle={r.reserved > 0 ? `${r.variant_name} · ${t('stock.reserved')} ${qty(r.reserved, r.base_unit)}` : r.variant_name}
            right={qty(r.available, r.base_unit)}
            rightSub={t('stock.available')}
            tone={tone[r.level]}
            onPress={() => router.push({ pathname: '/product/[id]', params: { id: r.variant_id } })}
          />
        )}
      />
      {store?.can('products.manage') ? (
        <View style={{ padding: space(4) }}>
          <Button title={`+ ${t('stock.addProduct')}`} onPress={() => router.push('/product/new')} />
        </View>
      ) : null}
    </View>
  );
}
