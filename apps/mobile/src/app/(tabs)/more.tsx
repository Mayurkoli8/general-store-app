import { useState } from 'react';
import { Image, Switch, Text, View } from 'react-native';
import { Alert } from '../../lib/dialog';
import { useRouter, type Href } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Body, Button, Card, Chip, Chips, H2, Label, RowItem, Screen, Small, ok, useToast } from '../../components/ui';
import { useApp } from '../../lib/AppContext';
import { LANGUAGES, setLanguage } from '../../lib/i18n';
import { relTime } from '../../lib/format';
import { backupToDrive } from '../../lib/backup';
import { checkForUpdate, currentVersion, downloadAndInstall } from '../../lib/updates';
import { colors, space } from '../../lib/theme';

/** Settings (UX spec L): the client's profile, sync, menu, security, backup, language, updates. */
export default function Settings() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const toast = useToast();
  const { store, session, business, syncStatus: st, syncNow, signOut, requireLock, setRequireLock, needsReauth } = useApp();
  const [updating, setUpdating] = useState<number | null>(null);
  const can = (p: Parameters<NonNullable<typeof store>['can']>[0]) => !!store?.can(p);
  const items: [string, Href, boolean][] = [
    [t('home.newSale'), '/retail', can('retail.sell')],
    [t('retailer.title'), '/retailers', can('retailers.view')],
    [t('payment.pending'), '/payments', can('payments.collect') || can('payments.view_all')],
    [t('more.retailSales'), '/retail-history', can('retail.sell')],
    [t('more.purchases'), '/purchases', can('purchases.manage')],
    [t('more.suppliers'), '/suppliers', can('suppliers.manage') || can('purchases.manage')],
    [t('more.cash'), '/cash', can('payments.view_all') || can('reports.financial')],
    [t('production.title'), '/production', can('production.manage')],
    [t('more.reports'), '/reports', can('reports.basic') || can('reports.financial')],
    [t('more.team'), '/team', can('team.manage')],
  ];

  const syncText = !st
    ? ''
    : needsReauth
      ? t('sync.relogin')
      : st.phase === 'syncing'
        ? t('sync.syncing')
        : st.pending > 0
          ? t('sync.pending', { count: st.pending })
          : st.phase === 'offline'
            ? t('sync.offline')
            : st.phase === 'error'
              ? t('sync.failed')
              : t('sync.synced');
  const syncColor = needsReauth || st?.phase === 'error' ? colors.danger : st?.pending ? colors.warn : colors.success;

  const logout = () => {
    const pending = st?.pending ?? 0;
    Alert.alert(t('more.logout'), pending > 0 ? t('more.logoutPending', { count: pending }) : undefined, [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('more.logout'), style: 'destructive', onPress: () => signOut().then(() => router.replace('/welcome')) },
    ]);
  };

  const v = currentVersion();
  return (
    <Screen>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
          {business?.logo ? <Image source={{ uri: business.logo }} style={{ width: 56, height: 56, borderRadius: 12 }} /> : null}
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 20, fontWeight: '800', color: colors.primaryDark }}>{business?.name ?? session?.businessName}</Text>
            <Small>
              {session?.userName} · {session?.roleCode ? t(`more.roles.${session.roleCode}`, { defaultValue: session.roleCode }) : ''}
            </Small>
            {can('team.manage') ? <Small>{t('auth.businessCode')}: {session?.businessCode}</Small> : null}
          </View>
        </View>
      </Card>

      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
          <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: syncColor }} />
          <Body bold>{syncText}</Body>
        </View>
        <Small>{t('sync.lastSynced', { time: st?.lastSyncAt ? relTime(st.lastSyncAt) : t('sync.never') })}</Small>
        <View style={{ flexDirection: 'row', gap: space(2), marginTop: space(2) }}>
          <Button small title={t('sync.syncNow')} onPress={syncNow} busy={st?.phase === 'syncing'} style={{ flex: 1 }} />
          <Button small variant="secondary" title={t('sync.details')} onPress={() => router.push('/sync')} style={{ flex: 1 }} />
        </View>
      </Card>

      {items
        .filter(([, , show]) => show)
        .map(([label, href]) => (
          <RowItem key={label} title={label} onPress={() => router.push(href)} />
        ))}

      <H2>{t('settings.security')}</H2>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flex: 1, paddingRight: space(3) }}>
            <Body>{t('settings.lockApp')}</Body>
            <Small>{t('settings.lockAppHint')}</Small>
          </View>
          <Switch value={requireLock} onValueChange={(on) => void setRequireLock(on)} trackColor={{ true: colors.primary }} />
        </View>
      </Card>

      {can('backup.manage') ? (
        <>
          <H2>{t('settings.backup')}</H2>
          <Card>
            <Small>{t('settings.backupHint')}</Small>
            <Button
              title={t('settings.backupDrive')}
              variant="secondary"
              onPress={async () => {
                await ok(() => backupToDrive(session?.businessCode ?? 'backup'));
              }}
            />
          </Card>
        </>
      ) : null}

      <H2>{t('more.language')}</H2>
      <Chips>
        {LANGUAGES.map((l) => (
          <Chip key={l.code} label={l.label} selected={i18n.language === l.code} onPress={() => setLanguage(l.code)} />
        ))}
      </Chips>

      <H2>{t('settings.app')}</H2>
      <Card>
        <Label>{t('settings.version', { version: v.name })}</Label>
        <Button
          small
          variant="secondary"
          busy={updating != null && updating < 1}
          title={updating != null ? t('update.downloading', { pct: Math.round(updating * 100) }) : t('settings.checkUpdate')}
          onPress={async () => {
            const info = await checkForUpdate();
            if (!info) return toast(t('settings.upToDate'));
            Alert.alert(t('update.title'), t('update.body', { version: info.versionName, mb: (info.sizeBytes / 1e6).toFixed(0) }), [
              { text: t('update.later'), style: 'cancel' },
              {
                text: t('update.now'),
                onPress: () => {
                  setUpdating(0);
                  downloadAndInstall(info, setUpdating)
                    .catch((e: unknown) => Alert.alert('', e instanceof Error ? e.message : String(e)))
                    .finally(() => setUpdating(null));
                },
              },
            ]);
          }}
        />
      </Card>

      <RowItem title={t('more.logout')} onPress={logout} tone="danger" />
    </Screen>
  );
}
