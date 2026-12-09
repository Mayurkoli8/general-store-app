import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { useFocusEffect } from 'expo-router';
import { LocalStore, SyncClient, migrate, type SyncStatus, type SyncTransport } from '@mm/client-data';
import { effectivePermissions } from '@mm/core';
import { openBusinessDb, deleteBusinessDb } from './expoDriver';
import { AccountLocked, ReauthRequired, transport } from './api';
import { checkVerifier, clearSession, getRequireLock, loadSession, saveSession, saveVerifier, setRequireLock as storeRequireLock, updateSession, type StoredSession } from './session';
import { applyBrand } from './theme';

export type Phase = 'loading' | 'signedOut' | 'locked' | 'ready';

/**
 * Licence enforcement: a phone that has not reached the server for this long stops working until it syncs,
 * so a business locked by the provider cannot keep using the app by staying offline.
 */
export const OFFLINE_GRACE_DAYS = 7;

export interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  session: Omit<StoredSession, 'unlock'>;
}

interface Ctx {
  phase: Phase;
  session: StoredSession | null;
  store: LocalStore | null;
  sync: SyncClient | null;
  syncStatus: SyncStatus | null;
  needsReauth: boolean;
  /** Set when the provider has locked this business (message from the server). */
  accountLocked: string | null;
  /** True when the phone has not synced for more than OFFLINE_GRACE_DAYS. */
  offlineTooLong: boolean;
  /** The client's own branding, set by the provider in the admin site. */
  business: Business | null;
  requireLock: boolean;
  setRequireLock: (on: boolean) => Promise<void>;
  /** Increments whenever local data changes, so screens re-query. */
  version: number;
  /** Call after any local write: refreshes screens and schedules a sync. */
  changed: () => void;
  signIn: (res: LoginResponse, secret: string, unlock: 'PIN' | 'PASSWORD') => Promise<void>;
  unlock: (secret: string) => Promise<boolean>;
  signOut: () => Promise<void>;
  syncNow: () => Promise<void>;
}

export interface Business {
  name: string;
  color: string | null;
  logo: string | null;
}

const AppCtx = createContext<Ctx | null>(null);

export function useApp(): Ctx {
  const c = useContext(AppCtx);
  if (!c) throw new Error('useApp outside AppProvider');
  return c;
}

/** Store for screens that only render when signed in. */
export function useStore(): LocalStore {
  const { store } = useApp();
  if (!store) throw new Error('Not signed in');
  return store;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [session, setSession] = useState<StoredSession | null>(null);
  const [store, setStore] = useState<LocalStore | null>(null);
  const [sync, setSync] = useState<SyncClient | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [accountLocked, setAccountLocked] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [business, setBusiness] = useState<Business | null>(null);
  const [requireLock, setRequireLockState] = useState(false);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  const open = useCallback(async (s: StoredSession) => {
    const db = await openBusinessDb(s.businessId);
    await migrate(db);
    const local = new LocalStore(db, { ...s, permissions: new Set(s.permissions) });
    const watched: SyncTransport = {
      push: (r) => transport.push(r).catch(flagReauth),
      pull: (a, b) => transport.pull(a, b).catch(flagReauth),
    };
    function flagReauth(e: unknown): never {
      if (e instanceof ReauthRequired) setNeedsReauth(true);
      if (e instanceof AccountLocked) setAccountLocked(e.message);
      throw e;
    }
    const client = new SyncClient(db, watched, { deviceId: s.deviceId });
    client.subscribe((st) => {
      setSyncStatus(st);
      if (st.phase === 'idle') {
        setNeedsReauth(false);
        setAccountLocked(null);
      }
    });
    setStore(local);
    setSync(client);
    setSession(s);
    setSyncStatus(await client.status());
    return { db, local, client };
  }, []);

  /** Business name / logo / brand colour from the synced business row (settings.brand). */
  const loadBusiness = useCallback(async (db: LocalStore['db']) => {
    const row = await db.get<{ name: string; settings: string | null }>('SELECT name, settings FROM businesses LIMIT 1');
    if (!row) return;
    const settings = row.settings ? (JSON.parse(row.settings) as { brand?: { color?: string; logo?: string } }) : {};
    const next = { name: row.name, color: settings.brand?.color ?? null, logo: settings.brand?.logo ?? null };
    applyBrand(next.color);
    setBusiness((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  }, []);

  // Cold start: restore session. Opens straight in unless the owner turned on "lock with PIN".
  useEffect(() => {
    (async () => {
      const s = await loadSession();
      if (!s) return setPhase('signedOut');
      const { db } = await open(s);
      await loadBusiness(db).catch(() => undefined);
      const lock = await getRequireLock();
      setRequireLockState(lock);
      setPhase(lock ? 'locked' : 'ready');
    })().catch(() => setPhase('signedOut'));
  }, [open, loadBusiness]);

  /** After a pull, the owner may have changed this employee's role: refresh permissions from local data. */
  const refreshPermissions = useCallback(async () => {
    if (!store || !session) return;
    const m = await store.db.get<{ status: string; permissions: string; extra: string | null; revoked: string | null; code: string | null }>(
      `SELECT m.status, r.permissions, m.extra_permissions AS extra, m.revoked_permissions AS revoked, r.code
         FROM business_memberships m JOIN roles r ON r.id = m.role_id WHERE m.user_id = ?`,
      [session.userId],
    );
    if (!m) return;
    const perms = [...effectivePermissions({
      rolePermissions: JSON.parse(m.permissions ?? '[]'),
      extraPermissions: m.extra ? JSON.parse(m.extra) : [],
      revokedPermissions: m.revoked ? JSON.parse(m.revoked) : [],
    })].sort();
    if (JSON.stringify(perms) !== JSON.stringify([...session.permissions].sort()) || m.code !== session.roleCode) {
      const next = { ...session, permissions: perms, roleCode: m.code };
      await updateSession(next);
      setSession(next);
      setStore(new LocalStore(store.db, { ...next, permissions: new Set(perms) }));
    }
  }, [store, session]);

  const syncNow = useCallback(async () => {
    if (!sync) return;
    await sync.sync();
    if (sync.lastChanges > 0) {
      await refreshPermissions();
      if (store) await loadBusiness(store.db).catch(() => undefined);
      setVersion((v) => v + 1);
    }
  }, [sync, store, refreshPermissions, loadBusiness]);

  const changed = useCallback(() => {
    setVersion((v) => v + 1);
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => void syncNow(), 3000);
  }, [syncNow]);

  // Sync triggers: connectivity regained, app foregrounded, and a periodic check that respects backoff.
  useEffect(() => {
    if (phase !== 'ready' || !sync) return;
    void syncNow();
    const unNet = NetInfo.addEventListener((st) => {
      if (st.isConnected && sync.shouldRetryNow()) void syncNow();
    });
    const appSub = AppState.addEventListener('change', (st) => {
      if (st === 'active') void syncNow();
    });
    // Several employees work at once: while the app is open, pick up their changes every 30 s.
    const timer = setInterval(() => {
      if (AppState.currentState === 'active' && sync.shouldRetryNow()) void syncNow();
    }, 30_000);
    return () => {
      unNet();
      appSub.remove();
      clearInterval(timer);
    };
  }, [phase, sync]); // eslint-disable-line react-hooks/exhaustive-deps

  const signIn = useCallback(
    async (res: LoginResponse, secret: string, unlock: 'PIN' | 'PASSWORD') => {
      const s: StoredSession = { ...res.session, unlock };
      await saveSession(s, res);
      await saveVerifier(secret);
      const { client, db } = await open(s);
      await client.sync(); // first download (online, right after login)
      await loadBusiness(db).catch(() => undefined);
      setNeedsReauth(false);
      setPhase('ready');
      setVersion((v) => v + 1);
    },
    [open, loadBusiness],
  );

  const unlock = useCallback(async (secret: string) => {
    const ok = await checkVerifier(secret);
    if (ok) setPhase('ready');
    return ok;
  }, []);

  const signOut = useCallback(async () => {
    if (session) await deleteBusinessDb(session.businessId);
    await clearSession();
    setStore(null);
    setSync(null);
    setSession(null);
    setSyncStatus(null);
    setPhase('signedOut');
  }, [session]);

  const last = syncStatus?.lastSyncAt;
  const offlineTooLong = phase === 'ready' && !!last && Date.now() - new Date(last).getTime() > OFFLINE_GRACE_DAYS * 86400_000;

  const setRequireLock = useCallback(async (on: boolean) => {
    await storeRequireLock(on);
    setRequireLockState(on);
  }, []);

  const value = useMemo<Ctx>(
    () => ({
      phase, session, store, sync, syncStatus, needsReauth, accountLocked, offlineTooLong, business, requireLock, setRequireLock,
      version, changed, signIn, unlock, signOut, syncNow,
    }),
    [phase, session, store, sync, syncStatus, needsReauth, accountLocked, offlineTooLong, business, requireLock, setRequireLock, version, changed, signIn, unlock, signOut, syncNow],
  );
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

/** Run a local query; re-runs when data changes, when deps change, and when the screen regains focus. */
export function useLocal<T>(fn: (store: LocalStore) => Promise<T>, deps: unknown[] = []) {
  const { store, version } = useApp();
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  useFocusEffect(
    useCallback(() => {
      setFocusTick((n) => n + 1);
    }, []),
  );
  useEffect(() => {
    if (!store) return;
    let alive = true;
    fn(store)
      .then((d) => alive && (setData(d), setError(null)))
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [store, version, focusTick, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  return { data, error, loading: data === undefined && !error };
}
