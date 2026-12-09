import { Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button, Label, Screen } from './ui';
import { OFFLINE_GRACE_DAYS, useApp } from '../lib/AppContext';
import { relTime } from '../lib/format';
import { colors, space } from '../lib/theme';

/**
 * Shown instead of the whole app when the provider has locked the business, or when the phone
 * has not reached the server for OFFLINE_GRACE_DAYS. Local data is kept; it unlocks as soon as a sync succeeds.
 */
export function Blocked() {
  const { t } = useTranslation();
  const { accountLocked, syncNow, syncStatus, session } = useApp();
  return (
    <Screen>
      <View style={{ marginTop: space(20), gap: space(4), alignItems: 'center' }}>
        <Text style={{ fontSize: 48 }}>🔒</Text>
        <Text style={{ fontSize: 22, fontWeight: '800', color: colors.danger, textAlign: 'center' }}>
          {accountLocked ? t('blocked.lockedTitle') : t('blocked.offlineTitle')}
        </Text>
        <Text style={{ fontSize: 17, color: colors.text, textAlign: 'center' }}>
          {accountLocked ?? t('blocked.offlineBody', { days: OFFLINE_GRACE_DAYS })}
        </Text>
        <Label>
          {session?.businessName} · {t('sync.lastSynced', { time: relTime(syncStatus?.lastSyncAt) })}
        </Label>
        <Label>{t('blocked.dataSafe')}</Label>
        <Button title={t('blocked.checkAgain')} onPress={syncNow} busy={syncStatus?.phase === 'syncing'} style={{ alignSelf: 'stretch' }} />
      </View>
    </Screen>
  );
}
