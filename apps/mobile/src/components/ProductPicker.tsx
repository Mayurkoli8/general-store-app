import { useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useTranslation } from 'react-i18next';
import { findVariantByBarcode, frequentVariants, listStock, type StockRow } from '@mm/client-data';
import { Button, Chip, Chips, Label, RowItem, SearchBar, attempt } from './ui';
import { useApp, useLocal } from '../lib/AppContext';
import { productName, qty } from '../lib/format';
import { colors, space } from '../lib/theme';

/**
 * Search / frequent chips / barcode scan, shared by retail sale, order and purchase screens.
 * Scanning works offline: it looks up the barcode in the local catalogue (PRD §22.5).
 */
export function ProductPicker({ onPick, showFrequent = true, priceKind }: { onPick: (r: StockRow) => void; showFrequent?: boolean; priceKind?: 'retail' | 'wholesale' }) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [scanning, setScanning] = useState(false);
  const { data: results } = useLocal((s) => (search.trim() ? listStock(s, { search }) : Promise.resolve([])), [search]);
  const { data: frequent } = useLocal(async (s) => {
    if (!showFrequent) return [];
    const ids = await frequentVariants(s);
    return ids.length ? listStock(s, { variantIds: ids }) : (await listStock(s)).slice(0, 12);
  });
  const price = (r: StockRow) =>
    priceKind ? ` · ₹${(priceKind === 'retail' ? r.retail_price_paise : r.wholesale_price_paise) / 100}/${r.price_unit}` : '';

  return (
    <View style={{ gap: space(3) }}>
      <SearchBar value={search} onChangeText={setSearch} right={<Button small variant="secondary" title={`▥ ${t('common.scan')}`} onPress={() => setScanning(true)} />} />
      {search.trim() ? (
        <View>
          {(results ?? []).slice(0, 20).map((r) => (
            <RowItem
              key={r.variant_id}
              title={productName(r.product_name, r.name_local)}
              subtitle={r.variant_name + price(r)}
              right={qty(r.available, r.base_unit)}
              onPress={() => {
                onPick(r);
                setSearch('');
              }}
            />
          ))}
        </View>
      ) : showFrequent && frequent?.length ? (
        <>
          <Label>{t('retail.frequent')}</Label>
          <Chips>
            {frequent.map((r) => (
              <Chip key={r.variant_id} label={`${r.product_name}${r.variant_name !== 'Loose' ? ' ' + r.variant_name : ''}`} onPress={() => onPick(r)} />
            ))}
          </Chips>
        </>
      ) : null}
      <Scanner
        visible={scanning}
        onClose={() => setScanning(false)}
        onCode={async (code, store) => {
          setScanning(false);
          const r = await attempt(async () => {
            const found = await findVariantByBarcode(store, code);
            if (!found) throw new Error(`${t('product.barcode')} ${code}: ${t('common.none')}`);
            return found;
          });
          if (r) onPick(r);
        }}
      />
    </View>
  );
}

function Scanner({ visible, onClose, onCode }: { visible: boolean; onClose: () => void; onCode: (code: string, store: Parameters<typeof findVariantByBarcode>[0]) => void }) {
  const { t } = useTranslation();
  const [permission, requestPermission] = useCameraPermissions();
  const { store } = useApp();
  const [done, setDone] = useState(false);
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} onShow={() => setDone(false)}>
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        {!permission?.granted ? (
          <View style={{ flex: 1, justifyContent: 'center', padding: space(6), gap: space(4) }}>
            <Text style={{ color: '#fff', fontSize: 18 }}>{t('common.cameraNeeded')}</Text>
            <Button title={t('common.allowCamera')} onPress={() => void requestPermission()} />
          </View>
        ) : visible ? (
          <CameraView
            style={{ flex: 1 }}
            barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'qr'] }}
            onBarcodeScanned={(r) => {
              if (done || !store) return;
              setDone(true);
              onCode(r.data, store);
            }}
          />
        ) : null}
        <Pressable onPress={onClose} style={{ position: 'absolute', top: 48, right: 24, backgroundColor: colors.card, padding: 12, borderRadius: 999 }}>
          <Text style={{ fontSize: 18, fontWeight: '700' }}>✕</Text>
        </Pressable>
      </View>
    </Modal>
  );
}
