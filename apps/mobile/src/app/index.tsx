import { Redirect } from 'expo-router';
import { useApp } from '../lib/AppContext';
import { Loading } from '../components/ui';

export default function Start() {
  const { phase } = useApp();
  if (phase === 'loading') return <Loading />;
  if (phase === 'signedOut') return <Redirect href="/welcome" />;
  if (phase === 'locked') return <Redirect href="/unlock" />;
  return <Redirect href="/home" />;
}
