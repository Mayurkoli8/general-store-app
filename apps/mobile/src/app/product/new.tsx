import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { createProduct, listCategories, createCategory } from '@mm/client-data';
import { defaultEntryUnit, toBase, type BaseUnit } from '@mm/core';
import { Button, Card, Chip, Chips, Field, H2, Label, PromptSheet, Screen, attempt, useToast } from '../../components/ui';
import { useApp, useLocal } from '../../lib/AppContext';
import { parseNumber, parseRupees } from '../../lib/format';
import { space } from '../../lib/theme';

interface VariantForm {
  name: string;
  retail: string;
  wholesale: string;
  purchase: string;
  minStock: string;
  opening: string;
  barcode: string;
}

const blank = (name = ''): VariantForm => ({ name, retail: '', wholesale: '', purchase: '', minStock: '', opening: '', barcode: '' });

/** Add product (UX spec C3). Opening stock becomes an OPENING_STOCK movement, never a typed-in number. */
export default function NewProduct() {
  const { t } = useTranslation();
  const router = useRouter();
  const toast = useToast();
  const { changed, store } = useApp();
  const [name, setName] = useState('');
  const [nameMr, setNameMr] = useState('');
  const [brand, setBrand] = useState('');
  const [source, setSource] = useState<'IN_HOUSE' | 'EXTERNAL' | 'LOCAL_THIRD_PARTY'>('IN_HOUSE');
  const [baseUnit, setBaseUnit] = useState<BaseUnit>('g');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [newCat, setNewCat] = useState(false);
  const [variants, setVariants] = useState<VariantForm[]>([blank('Loose')]);
  const { data: categories } = useLocal((s) => listCategories(s));
  const unit = defaultEntryUnit(baseUnit);
  const unitLabel = unit === 'l' ? 'L' : unit;

  const setV = (i: number, k: keyof VariantForm) => (v: string) => setVariants(variants.map((x, j) => (j === i ? { ...x, [k]: v } : x)));

  const save = async () => {
    const ok = await attempt(() =>
      createProduct(store!, {
        name,
        nameLocal: nameMr ? { mr: nameMr } : undefined,
        brand: brand || undefined,
        source,
        categoryId,
        baseUnit,
        variants: variants.map((v) => ({
          name: v.name || '-',
          priceUnit: unit,
          retailPricePaise: parseRupees(v.retail) ?? 0,
          wholesalePricePaise: parseRupees(v.wholesale) ?? 0,
          purchasePricePaise: parseRupees(v.purchase) ?? 0,
          minStockBase: parseNumber(v.minStock) != null ? toBase(parseNumber(v.minStock)!, unit, baseUnit) : 0,
          openingStockBase: parseNumber(v.opening) != null ? toBase(parseNumber(v.opening)!, unit, baseUnit) : 0,
          barcode: v.barcode || undefined,
        })),
      }),
    );
    if (ok) {
      changed();
      toast(t('common.savedOnPhone'));
      router.back();
    }
  };

  return (
    <Screen footer={<Button title={t('common.save')} onPress={save} disabled={!name.trim()} />}>
      <Field label={t('product.name')} value={name} onChangeText={setName} />
      <Field label={t('product.localName')} value={nameMr} onChangeText={setNameMr} />
      <Label>{t('product.source')}</Label>
      <Chips>
        {(['IN_HOUSE', 'EXTERNAL', 'LOCAL_THIRD_PARTY'] as const).map((s) => (
          <Chip key={s} label={t(`product.${s}`)} selected={source === s} onPress={() => setSource(s)} />
        ))}
      </Chips>
      <Field label={`${t('product.brand')} (${t('common.optional')})`} value={brand} onChangeText={setBrand} />
      <Label>{t('common.category')}</Label>
      <Chips>
        {(categories ?? []).map((c) => (
          <Chip key={c.id} label={c.name} selected={categoryId === c.id} onPress={() => setCategoryId(categoryId === c.id ? null : c.id)} />
        ))}
        <Chip label="+" onPress={() => setNewCat(true)} />
      </Chips>
      <Label>{t('product.baseUnit')}</Label>
      <Chips>
        {(['g', 'ml', 'pcs'] as const).map((u) => (
          <Chip key={u} label={t(`product.${u}`)} selected={baseUnit === u} onPress={() => setBaseUnit(u)} />
        ))}
      </Chips>

      {variants.map((v, i) => (
        <Card key={i}>
          <H2 style={{ marginTop: 0 }}>{t('product.variant')} {i + 1}</H2>
          <Field label={t('product.variant')} value={v.name} onChangeText={setV(i, 'name')} placeholder="Loose / 100 g / 1 L" />
          <View style={{ flexDirection: 'row', gap: space(2) }}>
            <View style={{ flex: 1 }}>
              <Field label={`${t('product.retailPrice')} ₹/${unitLabel}`} value={v.retail} onChangeText={setV(i, 'retail')} keyboardType="decimal-pad" />
            </View>
            <View style={{ flex: 1 }}>
              <Field label={`${t('product.wholesalePrice')} ₹/${unitLabel}`} value={v.wholesale} onChangeText={setV(i, 'wholesale')} keyboardType="decimal-pad" />
            </View>
          </View>
          <Field label={`${t('product.purchasePrice')} ₹/${unitLabel}`} value={v.purchase} onChangeText={setV(i, 'purchase')} keyboardType="decimal-pad" />
          <View style={{ flexDirection: 'row', gap: space(2) }}>
            <View style={{ flex: 1 }}>
              <Field label={`${t('product.openingStock')} (${unitLabel})`} value={v.opening} onChangeText={setV(i, 'opening')} keyboardType="decimal-pad" />
            </View>
            <View style={{ flex: 1 }}>
              <Field label={`${t('product.minStock')} (${unitLabel})`} value={v.minStock} onChangeText={setV(i, 'minStock')} keyboardType="decimal-pad" />
            </View>
          </View>
          <Field label={`${t('product.barcode')} (${t('common.optional')})`} value={v.barcode} onChangeText={setV(i, 'barcode')} keyboardType="number-pad" />
          {variants.length > 1 ? <Button small variant="ghost" title={t('common.remove')} onPress={() => setVariants(variants.filter((_, j) => j !== i))} /> : null}
        </Card>
      ))}
      <Button variant="secondary" title={`+ ${t('product.addVariant')}`} onPress={() => setVariants([...variants, blank()])} />

      <PromptSheet
        visible={newCat}
        title={t('common.category')}
        onClose={() => setNewCat(false)}
        onSubmit={async (n) => {
          const id = await attempt(() => createCategory(store!, n));
          if (id) {
            setCategoryId(id);
            changed();
          }
          setNewCat(false);
        }}
      />
    </Screen>
  );
}
