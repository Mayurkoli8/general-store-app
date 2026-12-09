import { useState } from 'react';
import { Image, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Button, ErrorText, Field, Label, Screen } from '../components/ui';
import { useApp } from '../lib/AppContext';
import { colors, space } from '../lib/theme';

/** Works with no internet: checks the PIN/password against a hash stored on the phone. */
export default function Unlock() {
  const { t } = useTranslation();
  const router = useRouter();
  const { session, unlock, business } = useApp();
  const [secret, setSecret] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const isPin = session?.unlock === 'PIN';

  const submit = async () => {
    if (await unlock(secret)) router.replace('/home');
    else {
      setErr(t('auth.wrong'));
      setSecret('');
    }
  };

  return (
    <Screen footer={<Button title={t('auth.unlock')} onPress={submit} disabled={!secret} />}>
      <View style={{ alignItems: 'center', marginTop: space(16), gap: space(2) }}>
        {business?.logo ? <Image source={{ uri: business.logo }} style={{ width: 96, height: 96, borderRadius: 20 }} /> : null}
        <Text style={{ fontSize: 28, fontWeight: '800', color: colors.primary }}>{business?.name ?? session?.businessName}</Text>
        <Label>{session?.userName}</Label>
      </View>
      <Field
        label={isPin ? t('auth.enterPin') : t('auth.enterPassword')}
        value={secret}
        onChangeText={setSecret}
        secure
        autoFocus
        keyboardType={isPin ? 'number-pad' : 'default'}
      />
      <ErrorText text={err} />
    </Screen>
  );
}
