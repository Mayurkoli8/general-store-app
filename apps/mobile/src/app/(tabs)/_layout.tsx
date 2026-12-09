import { Image, Text, View, type ColorValue } from 'react-native';
import { Redirect, Tabs } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useApp } from '../../lib/AppContext';
import { colors } from '../../lib/theme';

const icon = (glyph: string) => ({ color }: { color: ColorValue }) => <Text style={{ fontSize: 22, color }}>{glyph}</Text>;

/** Navigation adapts to the role: tabs a person cannot use are hidden, not disabled (UX spec §0). */
export default function TabsLayout() {
  const { t } = useTranslation();
  const { phase, store, business } = useApp();
  if (phase !== 'ready' || !store) return <Redirect href="/" />;
  const can = (p: Parameters<typeof store.can>[0]) => store.can(p);
  const showStock = can('products.manage') || can('stock.adjust');
  const showRetailers = can('orders.create') && !can('products.manage');
  const showOrders = can('orders.create') || can('orders.view_all');
  const showDelivery = can('delivery.plan') || can('delivery.execute');
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: { fontSize: 13, fontWeight: '600' },
        tabBarStyle: { height: 64, paddingBottom: 8 },
        headerStyle: { backgroundColor: colors.bg },
        headerTitleStyle: { fontWeight: '700', color: colors.text },
      }}
    >
      <Tabs.Screen
        name="home"
        options={{
          title: t('tabs.home'),
          tabBarIcon: icon('⌂'),
          // The client's own name and logo on their home screen.
          headerTitle: () => (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              {business?.logo ? <Image source={{ uri: business.logo }} style={{ width: 34, height: 34, borderRadius: 8 }} /> : null}
              <Text style={{ fontSize: 19, fontWeight: '800', color: colors.primaryDark }} numberOfLines={1}>
                {business?.name ?? t('appName')}
              </Text>
            </View>
          ),
        }}
      />
      <Tabs.Screen name="stock" options={{ title: t('tabs.stock'), tabBarIcon: icon('▦'), href: showStock ? undefined : null }} />
      <Tabs.Screen name="retailers" options={{ title: t('tabs.retailers'), tabBarIcon: icon('◫'), href: showRetailers ? undefined : null }} />
      <Tabs.Screen name="orders" options={{ title: t('tabs.orders'), tabBarIcon: icon('☰'), href: showOrders ? undefined : null }} />
      <Tabs.Screen name="delivery" options={{ title: t('tabs.delivery'), tabBarIcon: icon('⛟'), href: showDelivery ? undefined : null }} />
      <Tabs.Screen name="more" options={{ title: t('tabs.more'), tabBarIcon: icon('⋯') }} />
    </Tabs>
  );
}
