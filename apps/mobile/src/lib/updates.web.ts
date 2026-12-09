/** The web app updates itself on every deploy (service worker), so there is nothing to download. */
import Constants from 'expo-constants';

export interface UpdateInfo {
  versionName: string;
  versionCode: number;
  url: string;
  sizeBytes: number;
  notes: string;
}

export function currentVersion() {
  return { name: `${Constants.expoConfig?.version ?? ''} (web)`, code: 0 };
}

export async function checkForUpdate(): Promise<UpdateInfo | null> {
  return null;
}

export async function downloadAndInstall(): Promise<void> {
  throw new Error('Updates are automatic in the web app');
}
