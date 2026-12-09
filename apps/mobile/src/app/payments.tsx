import { useRouter } from 'expo-router';
import { pendingPayments } from '@mm/client-data';
import { Empty, RowItem, Screen } from '../components/ui';
import { useLocal } from '../lib/AppContext';
import { inr, relTime } from '../lib/format';

/** Retailers who owe money, largest first (UX spec I1). */
export default function PendingPayments() {
  const router = useRouter();
  const { data } = useLocal((s) => pendingPayments(s));
  return (
    <Screen padded={false}>
      {(data ?? []).length === 0 ? <Empty /> : null}
      {(data ?? []).map((r) => (
        <RowItem
          key={r.id}
          title={r.shop_name}
          subtitle={[r.area_name, r.last_payment_at ? relTime(r.last_payment_at) : null].filter(Boolean).join(' · ')}
          right={inr(r.balance_paise)}
          tone="warn"
          onPress={() => router.push({ pathname: '/payment', params: { partyId: r.id, partyType: 'RETAILER' } })}
        />
      ))}
    </Screen>
  );
}
