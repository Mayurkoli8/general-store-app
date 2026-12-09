import { useState } from 'react';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { createSupplier, listSuppliers } from '@mm/client-data';
import { Button, Empty, PromptSheet, RowItem, Screen, SearchBar, attempt } from '../components/ui';
import { useApp, useLocal } from '../lib/AppContext';
import { inr } from '../lib/format';

/** Suppliers with what we owe them (UX spec E3). Tap to record a payment. */
export default function Suppliers() {
  const { t } = useTranslation();
  const router = useRouter();
  const { store, changed } = useApp();
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const { data } = useLocal((s) => listSuppliers(s, search), [search]);
  return (
    <Screen footer={<Button title={`+ ${t('purchase.addSupplier')}`} onPress={() => setAdding(true)} />}>
      <SearchBar value={search} onChangeText={setSearch} />
      {(data ?? []).length === 0 ? <Empty /> : null}
      {(data ?? []).map((s) => (
        <RowItem
          key={s.id}
          title={s.name}
          subtitle={s.phone}
          right={inr(s.balance_paise)}
          rightSub={t('retailer.balance')}
          tone={s.balance_paise > 0 ? 'warn' : undefined}
          onPress={() => router.push({ pathname: '/purchases', params: { supplierId: s.id, name: s.name } })}
        />
      ))}
      <PromptSheet
        visible={adding}
        title={t('purchase.addSupplier')}
        label={t('common.name')}
        onClose={() => setAdding(false)}
        onSubmit={async (name) => {
          setAdding(false);
          if (await attempt(() => createSupplier(store!, { name }))) changed();
        }}
      />
    </Screen>
  );
}
