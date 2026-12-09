import { OfflineError, type SyncTransport } from '@mm/client-data';
import type { PullResponse, PushRequest, PushResponse } from '@mm/core';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { getTokens, saveTokens } from './session';

/** Set EXPO_PUBLIC_API_URL to your server (for a phone on the same Wi-Fi: http://<PC LAN IP>:4000). */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Raised when the refresh token is no longer valid. The user stays in the app; only syncing pauses. */
export class ReauthRequired extends ApiError {}

/** The provider has locked this business (HTTP 423), e.g. for non-payment. */
export class AccountLocked extends ApiError {}

const device = { platform: Platform.OS, appVersion: Constants.expoConfig?.version ?? '0' };

async function raw(path: string, init: RequestInit & { token?: string | null } = {}): Promise<Response> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (init.token) headers.authorization = `Bearer ${init.token}`;
  try {
    return await fetch(API_URL + path, { ...init, headers: { ...headers, ...(init.headers as Record<string, string>) } });
  } catch {
    throw new OfflineError('No internet connection');
  }
}

async function parse<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  const msg = (body as { error?: string }).error ?? `Error ${res.status}`;
  if (res.status === 423) throw new AccountLocked(423, msg);
  if (!res.ok) throw new ApiError(res.status, msg);
  return body as T;
}

/** Unauthenticated calls (login/register). */
export async function post<T>(path: string, body: unknown): Promise<T> {
  return parse<T>(await raw(path, { method: 'POST', body: JSON.stringify({ ...(body as object), device }) }));
}

let refreshing: Promise<string> | null = null;

async function refreshAccess(): Promise<string> {
  refreshing ??= (async () => {
    const { refreshToken } = await getTokens();
    if (!refreshToken) throw new ReauthRequired(401, 'Please log in again to sync');
    const res = await raw('/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken }) });
    if (res.status === 423) return parse<never>(res);
    if (res.status === 401 || res.status === 403) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new ReauthRequired(res.status, body.error ?? 'Please log in again to sync');
    }
    const out = await parse<{ accessToken: string; refreshToken: string }>(res);
    await saveTokens(out);
    return out.accessToken;
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

/** Authenticated call with one automatic token refresh. */
export async function authed<T>(path: string, init: RequestInit = {}): Promise<T> {
  let { accessToken } = await getTokens();
  let res = await raw(path, { ...init, token: accessToken });
  if (res.status === 401) {
    accessToken = await refreshAccess();
    res = await raw(path, { ...init, token: accessToken });
  }
  if (res.status === 403) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(403, body.error ?? 'Not allowed');
  }
  return parse<T>(res);
}

export const transport: SyncTransport = {
  push: (req: PushRequest) => authed<PushResponse>('/sync/push', { method: 'POST', body: JSON.stringify(req) }),
  pull: (since: number, limit: number) => authed<PullResponse>(`/sync/pull?since=${since}&limit=${limit}`),
};
