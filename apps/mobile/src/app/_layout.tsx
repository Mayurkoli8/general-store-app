import { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as Crypto from 'expo-crypto';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { setRandomSource } from '@mm/core';
import { AppProvider, useApp } from '../lib/AppContext';
import { Blocked } from '../components/Blocked';
import { UpdatePrompt } from '../components/UpdatePrompt';
import { initI18n } from '../lib/i18n';
import { registerBackgroundSync } from '../lib/background';
import { colors } from '../lib/theme';
import { Loading, ToastProvider } from '../components/ui';

// React Native has no global crypto: give the UUIDv7 generator a secure random source.
setRandomSource((bytes) => Crypto.getRandomValues(bytes));

export default function RootLayout() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    initI18n().then(() => setReady(true));
    void registerBackgroundSync();
  }, []);
  if (!ready) return <Loading />;
  return (
    <SafeAreaProvider>
      <AppProvider>
        <ToastProvider>
          <StatusBar style="dark" />
          <Branded />
        </ToastProvider>
      </AppProvider>
    </SafeAreaProvider>
  );
}

/** Re-mounts the app when the client's brand colour changes, so every screen picks up the palette. */
function Branded() {
  const { business, phase } = useApp();
  return (
    <>
      <Screens key={business?.color ?? 'default'} />
      {phase === 'ready' ? <UpdatePrompt /> : null}
    </>
  );
}

function Screens() {
  const { t } = useTranslation();
  const { phase, accountLocked, offlineTooLong } = useApp();
  // Provider lock or too long offline: block everything until the server says OK again.
  if (phase === 'ready' && (accountLocked || offlineTooLong)) return <Blocked />;
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.bg },
        headerTintColor: colors.primaryDark,
        headerTitleStyle: { fontWeight: '700' },
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="welcome" options={{ headerShown: false }} />
      <Stack.Screen name="login" options={{ title: t('auth.login') }} />
      <Stack.Screen name="unlock" options={{ headerShown: false }} />
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="product/new" options={{ title: t('stock.addProduct') }} />
      <Stack.Screen name="product/[id]" options={{ title: '' }} />
      <Stack.Screen name="retail" options={{ title: t('retail.title') }} />
      <Stack.Screen name="retailer/new" options={{ title: t('retailer.add') }} />
      <Stack.Screen name="retailer/[id]" options={{ title: '' }} />
      <Stack.Screen name="order/new" options={{ title: t('order.new') }} />
      <Stack.Screen name="order/[id]" options={{ title: '' }} />
      <Stack.Screen name="trip/new" options={{ title: t('trip.new') }} />
      <Stack.Screen name="trip/[id]/index" options={{ title: '' }} />
      <Stack.Screen name="trip/[id]/load" options={{ title: t('trip.loading') }} />
      <Stack.Screen name="trip/[id]/close" options={{ title: t('trip.close') }} />
      <Stack.Screen name="bill/[id]" options={{ title: t('bill.title') }} />
      <Stack.Screen name="payment" options={{ title: t('payment.record') }} />
      <Stack.Screen name="payments" options={{ title: t('payment.pending') }} />
      <Stack.Screen name="purchase/new" options={{ title: t('purchase.new') }} />
      <Stack.Screen name="team" options={{ title: t('more.team') }} />
      <Stack.Screen name="sync" options={{ title: t('more.sync') }} />
      <Stack.Screen name="reports" options={{ title: t('reports.title') }} />
      <Stack.Screen name="suppliers" options={{ title: t('more.suppliers') }} />
      <Stack.Screen name="purchases" options={{ title: t('more.purchases') }} />
      <Stack.Screen name="purchase/[id]" options={{ title: '' }} />
      <Stack.Screen name="retail-history" options={{ title: t('more.retailSales') }} />
      <Stack.Screen name="cash" options={{ title: t('more.cash') }} />
      <Stack.Screen name="production/index" options={{ title: t('production.title') }} />
      <Stack.Screen name="production/new" options={{ title: t('production.newBatch') }} />
      <Stack.Screen name="production/recipe" options={{ title: t('production.newRecipe') }} />
    </Stack>
  );
}
