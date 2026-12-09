import { useEffect, useState } from 'react';
import { Modal, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button } from './ui';
import { checkForUpdate, downloadAndInstall, type UpdateInfo } from '../lib/updates';
import { colors, space } from '../lib/theme';

/** Checks once per app start; if a newer version is published, offers to download and install it. */
export function UpdatePrompt() {
  const { t } = useTranslation();
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => void checkForUpdate().then(setInfo), 3000);
    return () => clearTimeout(timer);
  }, []);

  if (!info) return null;
  const mb = (info.sizeBytes / 1e6).toFixed(0);
  return (
    <Modal transparent animationType="fade" visible onRequestClose={() => { if (progress == null) setInfo(null); }}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: space(6) }}>
        <View style={{ backgroundColor: colors.card, borderRadius: 16, padding: space(5), gap: space(3) }}>
          <Text style={{ fontSize: 20, fontWeight: '800', color: colors.text }}>{t('update.title')}</Text>
          <Text style={{ fontSize: 16, color: colors.text }}>{t('update.body', { version: info.versionName, mb })}</Text>
          {info.notes ? <Text style={{ fontSize: 15, color: colors.muted }}>{info.notes}</Text> : null}
          {progress != null ? <Text style={{ fontSize: 16, fontWeight: '700', color: colors.primaryDark }}>{t('update.downloading', { pct: Math.round(progress * 100) })}</Text> : null}
          {error ? <Text style={{ color: colors.danger }}>{error}</Text> : null}
          <Text style={{ fontSize: 13, color: colors.muted }}>{t('update.hint')}</Text>
          <Button
            title={t('update.now')}
            busy={progress != null && progress < 1}
            onPress={async () => {
              setError(null);
              setProgress(0);
              try {
                await downloadAndInstall(info, setProgress);
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e));
                setProgress(null);
              }
            }}
          />
          {progress == null ? <Button title={t('update.later')} variant="ghost" onPress={() => setInfo(null)} /> : null}
        </View>
      </View>
    </Modal>
  );
}
