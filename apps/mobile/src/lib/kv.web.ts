/**
 * Web (iPhone "Add to Home Screen") storage: there is no OS keystore in the browser, so this uses
 * localStorage, which is scoped to this site. Tokens are short-lived and revocable from the server.
 */
export const kv = {
  get: async (k: string) => globalThis.localStorage?.getItem(k) ?? null,
  set: async (k: string, v: string) => globalThis.localStorage?.setItem(k, v),
  remove: async (k: string) => globalThis.localStorage?.removeItem(k),
};
