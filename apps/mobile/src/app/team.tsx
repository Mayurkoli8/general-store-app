import { useCallback, useEffect, useState } from 'react';
import { Alert } from '../lib/dialog';
import { useTranslation } from 'react-i18next';
import { Button, Card, Chip, Chips, ErrorText, Field, H2, Label, RowItem, Screen, Small, ok, useToast } from '../components/ui';
import { authed } from '../lib/api';
import { useApp } from '../lib/AppContext';
import { relTime } from '../lib/format';

interface Member {
  id: string;
  user_id: string;
  display_name: string;
  phone: string;
  status: string;
  role_code: string;
  role_name: string;
  last_seen_at: string | null;
}

const ROLES = ['MANAGER', 'SALES_REP', 'DELIVERY'] as const;

/** Team (UX spec L1). Needs internet: it creates login credentials on the server. */
export default function Team() {
  const { t } = useTranslation();
  const toast = useToast();
  const { session, syncNow } = useApp();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [f, setF] = useState({ name: '', phone: '', pin: '', role: 'SALES_REP' as string });

  const load = useCallback(async () => {
    try {
      setMembers(await authed<Member[]>('/team/members'));
      setErr(null);
    } catch (e) {
      setErr(`${t('more.onlineOnly')}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, [t]);
  useEffect(() => void load(), [load]);

  const add = async () => {
    if (await ok(() => authed('/team/members', { method: 'POST', body: JSON.stringify({ name: f.name, phone: f.phone, pin: f.pin, roleCode: f.role }) }))) {
      Alert.alert(f.name, `${t('auth.businessCode')}: ${session?.businessCode}\n${t('common.phone')}: ${f.phone}\nPIN: ${f.pin}`);
      setF({ name: '', phone: '', pin: '', role: f.role });
      await load();
      void syncNow();
    }
  };

  const toggle = async (m: Member) => {
    const status = m.status === 'ACTIVE' ? 'DEACTIVATED' : 'ACTIVE';
    if (await ok(() => authed(`/team/members/${m.id}`, { method: 'PATCH', body: JSON.stringify({ status }) }))) {
      toast(m.display_name + ' · ' + status);
      await load();
    }
  };

  return (
    <Screen>
      <ErrorText text={err} />
      {(members ?? []).map((m) => (
        <RowItem
          key={m.id}
          title={m.display_name}
          subtitle={`${t(`more.roles.${m.role_code}`, { defaultValue: m.role_name })} · ${m.phone} · ${m.last_seen_at ? relTime(m.last_seen_at) : '—'}`}
          right={m.status === 'ACTIVE' ? '✓' : '✕'}
          tone={m.status === 'ACTIVE' ? 'success' : 'danger'}
          onPress={m.user_id === session?.userId ? undefined : () => Alert.alert(m.display_name, undefined, [{ text: t('common.cancel'), style: 'cancel' }, { text: m.status === 'ACTIVE' ? t('common.deactivate') : t('common.activate'), onPress: () => void toggle(m) }])}
        />
      ))}
      <Card>
        <H2 style={{ marginTop: 0 }}>{t('more.addEmployee')}</H2>
        <Field label={t('common.name')} value={f.name} onChangeText={(v) => setF({ ...f, name: v })} />
        <Field label={t('common.phone')} value={f.phone} onChangeText={(v) => setF({ ...f, phone: v })} keyboardType="phone-pad" />
        <Field label={t('auth.pin')} value={f.pin} onChangeText={(v) => setF({ ...f, pin: v.replace(/\D/g, '') })} keyboardType="number-pad" maxLength={6} />
        <Label>{t('more.role')}</Label>
        <Chips>
          {ROLES.map((r) => (
            <Chip key={r} label={t(`more.roles.${r}`)} selected={f.role === r} onPress={() => setF({ ...f, role: r })} />
          ))}
        </Chips>
        <Small>{t('more.onlineOnly')}</Small>
        <Button title={t('more.addEmployee')} onPress={add} disabled={!f.name || !f.phone || f.pin.length < 4} />
      </Card>
    </Screen>
  );
}
