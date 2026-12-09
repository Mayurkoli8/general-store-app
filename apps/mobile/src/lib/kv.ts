/** Small key-value storage. Phones: the OS keystore (expo-secure-store). Web: see kv.web.ts. */
import * as SecureStore from 'expo-secure-store';

export const kv = {
  get: (k: string) => SecureStore.getItemAsync(k),
  set: (k: string, v: string) => SecureStore.setItemAsync(k, v),
  remove: (k: string) => SecureStore.deleteItemAsync(k),
};
