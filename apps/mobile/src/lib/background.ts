/**
 * Background sync (PRD §17.3): the OS wakes us roughly every 15+ minutes when it allows.
 * Must be imported at module scope (root layout), never inside a component.
 */
import * as TaskManager from 'expo-task-manager';
import * as BackgroundTask from 'expo-background-task';
import { SyncClient, migrate } from '@mm/client-data';
import { loadSession } from './session';
import { openBusinessDb } from './expoDriver';
import { transport } from './api';

export const SYNC_TASK = 'mm-background-sync';

TaskManager.defineTask(SYNC_TASK, async () => {
  try {
    const s = await loadSession();
    if (!s) return BackgroundTask.BackgroundTaskResult.Success;
    const db = await openBusinessDb(s.businessId);
    await migrate(db);
    const st = await new SyncClient(db, transport, { deviceId: s.deviceId }).sync();
    return st.phase === 'idle' ? BackgroundTask.BackgroundTaskResult.Success : BackgroundTask.BackgroundTaskResult.Failed;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

export async function registerBackgroundSync() {
  try {
    if (!(await TaskManager.isTaskRegisteredAsync(SYNC_TASK))) {
      await BackgroundTask.registerTaskAsync(SYNC_TASK, { minimumInterval: 15 });
    }
  } catch {
    // Not available (e.g. Expo Go / web). Foreground triggers still sync.
  }
}
