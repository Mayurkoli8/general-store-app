/**
 * Self-hosted app updates (the app is not on the Play Store).
 * The server publishes /app/latest.json + the APK (see apps/server/scripts/build-vercel.mjs).
 * Updates are signed with the same release key, so Android installs them over the old app and keeps all data.
 */
import { Platform } from 'react-native';
import * as Application from 'expo-application';
import * as IntentLauncher from 'expo-intent-launcher';
import { File, Paths } from 'expo-file-system';
import { API_URL } from './api';

export interface UpdateInfo {
  versionName: string;
  versionCode: number;
  url: string;
  sizeBytes: number;
  notes: string;
}

export function currentVersion() {
  return { name: Application.nativeApplicationVersion ?? '?', code: Number(Application.nativeBuildVersion ?? 0) };
}

/** Returns the newer release, or null when up to date / offline / not Android. */
export async function checkForUpdate(): Promise<UpdateInfo | null> {
  if (Platform.OS !== 'android') return null;
  try {
    const res = await fetch(`${API_URL}/app/latest.json`, { headers: { 'cache-control': 'no-cache' } });
    if (!res.ok) return null;
    const info = (await res.json()) as UpdateInfo;
    return info.versionCode > currentVersion().code ? info : null;
  } catch {
    return null;
  }
}

/** Downloads the APK (with progress 0..1) and opens Android's installer. */
export async function downloadAndInstall(info: UpdateInfo, onProgress: (p: number) => void): Promise<void> {
  const dest = new File(Paths.cache, `bsl-store-${info.versionCode}.apk`);
  if (dest.exists) dest.delete();
  const url = info.url.startsWith('http') ? info.url : `${API_URL}${info.url}`;
  const task = File.createDownloadTask(url, dest, {
    onProgress: ({ bytesWritten, totalBytes }) => onProgress(totalBytes > 0 ? bytesWritten / totalBytes : bytesWritten / Math.max(1, info.sizeBytes)),
  });
  const file = await task.downloadAsync();
  if (!file) throw new Error('Download did not finish');
  onProgress(1);
  // FLAG_GRANT_READ_URI_PERMISSION (1): lets the installer read our cached APK.
  await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
    data: file.contentUri,
    type: 'application/vnd.android.package-archive',
    flags: 1,
  });
}
