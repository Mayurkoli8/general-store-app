import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Button, Chip, Chips, Label, Screen } from '../components/ui';
import { LANGUAGES, setLanguage } from '../lib/i18n';
import { colors, space } from '../lib/theme';

export default function Welcome() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  return (
    <Screen>
      <View style={{ alignItems: 'center', marginTop: space(16), marginBottom: space(8), gap: space(2) }}>
        <Text style={{ fontSize: 34, fontWeight: '800', color: colors.primary }}>{t('appName')}</Text>
        <Label>{t('welcome.title')}</Label>
      </View>
      <Label>{t('welcome.chooseLanguage')}</Label>
      <Chips>
        {LANGUAGES.map((l) => (
          <Chip key={l.code} label={l.label} selected={i18n.language === l.code} onPress={() => setLanguage(l.code)} />
        ))}
      </Chips>
      <View style={{ height: space(8) }} />
      <Button title={t('welcome.employee')} onPress={() => router.push({ pathname: '/login', params: { mode: 'staff' } })} />
      <Button title={t('welcome.ownerLogin')} variant="secondary" onPress={() => router.push({ pathname: '/login', params: { mode: 'owner' } })} />
    </Screen>
  );
}
