import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Body, Button, Card, ErrorText, H2, Label, RowItem, Screen, Small, ok, useToast } from '../components/ui';
import { authed } from '../lib/api';
import { useApp, useLocal } from '../lib/AppContext';
import { dateTime, relTime } from '../lib/format';

interface Conflict {
  id: string;
  entity: string;
  field: string;
  server_value: unknown;
  client_value: unknown;
  client_user_name: string | null;
  created_at: string;
}

/**
 * Sync & backup (UX spec L4/L5): what is saved locally vs uploaded, problems the server refused,
 * conflicts to resolve (owner), manual Sync Now and Back up now.
 */
export default function Sync() {
  const { t } = useTranslation();
  const router = useRouter();
  const toast = useToast();
  const { sync, syncStatus: st, syncNow, store, needsReauth, signOut } = useApp();
  const { data: problems } = useLocal(() => (sync ? sync.problems() : Promise.resolve([])));
  const [conflicts, setConflicts] = useState<Conflict[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const canResolve = store?.can('conflicts.resolve');

  const loadConflicts = useCallback(async () => {
    if (!canResolve) return;
    try {
      setConflicts(await authed<Conflict[]>('/conflicts'));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }, [canResolve]);
  useEffect(() => void loadConflicts(), [loadConflicts]);

  const resolve = async (c: Conflict, keep: 'server' | 'client') => {
    if (await ok(() => authed(`/conflicts/${c.id}/resolve`, { method: 'POST', body: JSON.stringify({ keep }) }))) {
      await loadConflicts();
      await syncNow();
    }
  };

  return (
    <Screen>
      <Card>
        <Body bold>{st?.phase === 'syncing' ? t('sync.syncing') : st?.pending ? t('sync.pending', { count: st.pending }) : t('sync.synced')}</Body>
        <Small>{t('sync.lastSynced', { time: st?.lastSyncAt ? `${relTime(st.lastSyncAt)} (${dateTime(st.lastSyncAt)})` : t('sync.never') })}</Small>
        {st?.lastError ? <Small>{st.lastError}</Small> : null}
      </Card>
      <Button title={t('sync.syncNow')} onPress={syncNow} busy={st?.phase === 'syncing'} />
      {needsReauth ? (
        <Button
          title={t('sync.relogin')}
          variant="danger"
          onPress={async () => {
            // Only allowed when nothing is waiting to upload, so no work is lost.
            if ((st?.pending ?? 0) > 0) return toast(t('more.logoutPending', { count: st!.pending }));
            await signOut();
            router.replace('/welcome');
          }}
        />
      ) : null}

      {(problems ?? []).length ? <H2>{t('sync.problems')}</H2> : null}
      {(problems ?? []).map((p) => (
        <RowItem
          key={p.op_id}
          title={`${p.entity} · ${p.status}`}
          subtitle={`${dateTime(p.created_at)} · ${p.last_error ?? ''}`}
          tone="danger"
          onPress={async () => {
            await sync?.dismissProblem(p.op_id);
            await syncNow();
          }}
        />
      ))}

      {canResolve ? <H2>{t('sync.conflicts')}</H2> : null}
      <ErrorText text={err} />
      {(conflicts ?? []).map((c) => (
        <Card key={c.id}>
          <Label>
            {c.entity} · {c.field} · {c.client_user_name ?? ''} · {dateTime(c.created_at)}
          </Label>
          <Body>
            {t('sync.keepTheirs')}: {String(c.server_value)}
          </Body>
          <Body>
            {t('sync.useMine')}: {String(c.client_value)}
          </Body>
          <Button small variant="secondary" title={`${t('sync.keepTheirs')}: ${String(c.server_value)}`} onPress={() => resolve(c, 'server')} />
          <Button small title={`${t('sync.useMine')}: ${String(c.client_value)}`} onPress={() => resolve(c, 'client')} />
        </Card>
      ))}

    </Screen>
  );
}
