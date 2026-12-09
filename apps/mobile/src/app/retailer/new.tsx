import { useState } from 'react';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { createArea, createRetailer, listAreas } from '@mm/client-data';
import { Button, Chip, Chips, Field, Label, PromptSheet, Screen, attempt, useToast } from '../../components/ui';
import { useApp, useLocal } from '../../lib/AppContext';
import { parseRupees } from '../../lib/format';

/** Add retailer (UX spec F3). Villages are configurable data, not hard-coded. */
export default function NewRetailer() {
  const { t } = useTranslation();
  const router = useRouter();
  const toast = useToast();
  const { store, changed } = useApp();
  const { data: villages } = useLocal((s) => listAreas(s));
  const [f, setF] = useState({ shopName: '', ownerName: '', phone: '', address: '', opening: '' });
  const [areaId, setAreaId] = useState<string | null>(null);
  const [addingVillage, setAddingVillage] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });

  const save = async () => {
    const id = await attempt(() =>
      createRetailer(store!, {
        shopName: f.shopName,
        ownerName: f.ownerName || undefined,
        phone: f.phone || undefined,
        address: f.address || undefined,
        areaId,
        openingBalancePaise: store!.can('retailers.manage') ? (parseRupees(f.opening) ?? 0) : 0,
      }),
    );
    if (id) {
      changed();
      toast(t('common.savedOnPhone'));
      router.replace({ pathname: '/retailer/[id]', params: { id } });
    }
  };

  return (
    <Screen footer={<Button title={t('common.save')} onPress={save} disabled={!f.shopName.trim()} />}>
      <Field label={t('retailer.shopName')} value={f.shopName} onChangeText={set('shopName')} />
      <Field label={t('retailer.owner')} value={f.ownerName} onChangeText={set('ownerName')} />
      <Field label={t('common.phone')} value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" />
      <Label>{t('retailer.village')}</Label>
      <Chips>
        {(villages ?? []).map((a) => (
          <Chip key={a.id} label={a.name} selected={areaId === a.id} onPress={() => setAreaId(a.id)} />
        ))}
        <Chip label={`+ ${t('retailer.addVillage')}`} onPress={() => setAddingVillage(true)} />
      </Chips>
      <Field label={t('retailer.address')} value={f.address} onChangeText={set('address')} multiline />
      {store?.can('retailers.manage') ? (
        <Field label={`${t('retailer.openingBalance')} (₹)`} value={f.opening} onChangeText={set('opening')} keyboardType="decimal-pad" />
      ) : null}
      <PromptSheet
        visible={addingVillage}
        title={t('retailer.addVillage')}
        label={t('retailer.newVillage')}
        onClose={() => setAddingVillage(false)}
        onSubmit={async (name) => {
          const id = await attempt(() => createArea(store!, { name, level: 'VILLAGE' }));
          setAddingVillage(false);
          if (id) {
            setAreaId(id);
            changed();
          }
        }}
      />
    </Screen>
  );
}
