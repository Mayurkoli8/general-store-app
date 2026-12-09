/**
 * Owner backup: downloads the business's full data from the server and opens the share sheet,
 * where the owner picks Google Drive (or WhatsApp, email…). Works without a Google sign-in setup.
 */
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { authed } from './api';

export async function backupToDrive(businessCode: string): Promise<void> {
  const data = await authed<unknown>('/backup/download');
  const name = `${businessCode}-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  file.write(JSON.stringify(data));
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this phone');
  await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: 'Save backup to Google Drive' });
}
