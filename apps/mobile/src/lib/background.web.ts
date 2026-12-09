/** No background tasks in the browser; the app syncs while it is open. */
export const SYNC_TASK = 'mm-background-sync';
export async function registerBackgroundSync(): Promise<void> {}
