import { kv } from './kv';
import * as Crypto from 'expo-crypto';

/** What the server returns on login/register, persisted in the device keystore. */
export interface StoredSession {
  businessId: string;
  businessName: string;
  businessCode: string;
  userId: string;
  userName: string;
  memberId: string;
  roleCode: string | null;
  permissions: string[];
  deviceId: string;
  deviceCode: string;
  /** How the user unlocks the app offline. */
  unlock: 'PIN' | 'PASSWORD';
}

const K = { session: 'mm.session', access: 'mm.access', refresh: 'mm.refresh', verifier: 'mm.verifier', lock: 'mm.requireLock' };

/** Optional: ask for the PIN/password every time the app opens (off by default). */
export async function getRequireLock(): Promise<boolean> {
  return (await kv.get(K.lock)) === '1';
}

export async function setRequireLock(on: boolean): Promise<void> {
  await kv.set(K.lock, on ? '1' : '0');
}

export async function loadSession(): Promise<StoredSession | null> {
  const raw = await kv.get(K.session);
  return raw ? (JSON.parse(raw) as StoredSession) : null;
}

export async function saveSession(s: StoredSession, tokens: { accessToken: string; refreshToken: string }) {
  await kv.set(K.session, JSON.stringify(s));
  await saveTokens(tokens);
}

export async function updateSession(s: StoredSession) {
  await kv.set(K.session, JSON.stringify(s));
}

export async function saveTokens(t: { accessToken: string; refreshToken: string }) {
  await kv.set(K.access, t.accessToken);
  await kv.set(K.refresh, t.refreshToken);
}

export async function getTokens() {
  return { accessToken: await kv.get(K.access), refreshToken: await kv.get(K.refresh) };
}

export async function clearSession() {
  for (const k of Object.values(K)) await kv.remove(k);
}

/**
 * Offline unlock: we keep only a salted, stretched hash of the PIN/password (never the secret),
 * so the app can be unlocked without internet (PRD §17.2) and a network drop never logs anyone out.
 */
async function stretch(secret: string, salt: string): Promise<string> {
  let h = `${salt}:${secret}`;
  for (let i = 0; i < 2000; i++) h = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, h);
  return h;
}

export async function saveVerifier(secret: string) {
  const salt = Crypto.randomUUID();
  await kv.set(K.verifier, `${salt}$${await stretch(secret, salt)}`);
}

export async function checkVerifier(secret: string): Promise<boolean> {
  const v = await kv.get(K.verifier);
  if (!v) return false;
  const [salt, hash] = v.split('$');
  return (await stretch(secret, salt)) === hash;
}
