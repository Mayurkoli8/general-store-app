import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Button, ErrorText, Field, Screen, Small } from '../components/ui';
import { post } from '../lib/api';
import { useApp, type LoginResponse } from '../lib/AppContext';

/** Staff: business code + phone + PIN. Owner: phone + password. First login needs internet. */
export default function Login() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const staff = mode !== 'owner';
  const { t } = useTranslation();
  const router = useRouter();
  const { signIn } = useApp();
  const [code, setCode] = useState('');
  const [phone, setPhone] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async () => {
    setErr(null);
    setBusy(true);
    try {
      const res = await post<LoginResponse>(
        '/auth/login',
        staff ? { businessCode: code.trim().toUpperCase(), phone, pin: secret } : { phone, password: secret },
      );
      await signIn(res, secret, staff ? 'PIN' : 'PASSWORD');
      router.replace('/home');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen footer={<Button title={t('auth.login')} onPress={submit} busy={busy} disabled={!phone || !secret || (staff && !code)} />}>
      <Small>{t('auth.firstTimeOnline')}</Small>
      {staff ? <Field label={t('auth.businessCode')} value={code} onChangeText={setCode} placeholder="MAULI42" /> : null}
      <Field label={t('common.phone')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
      <Field
        label={staff ? t('auth.pin') : t('auth.password')}
        value={secret}
        onChangeText={setSecret}
        secure
        keyboardType={staff ? 'number-pad' : 'default'}
        maxLength={staff ? 6 : undefined}
      />
      {busy ? <Small>{t('auth.downloading')}</Small> : null}
      <ErrorText text={err} />
    </Screen>
  );
}
