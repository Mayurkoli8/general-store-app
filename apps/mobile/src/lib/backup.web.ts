/**
 * Web backup: on iPhone the share sheet can save the file to Google Drive or Files; elsewhere it downloads.
 */
import { authed } from './api';

export async function backupToDrive(businessCode: string): Promise<void> {
  const data = await authed<unknown>('/backup/download');
  const name = `${businessCode}-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([JSON.stringify(data)], name, { type: 'application/json' });
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    await nav.share({ files: [file], title: name });
    return;
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
