/**
 * UUIDv7 (RFC 9562): 48-bit unix-ms timestamp + random. Time-ordered, so it indexes well,
 * and globally unique, so devices can create records offline without coordination.
 */
type RandomFill = (bytes: Uint8Array) => Uint8Array;

let fillRandom: RandomFill = (bytes) => {
  const c = (globalThis as { crypto?: { getRandomValues?: RandomFill } }).crypto;
  if (!c?.getRandomValues) {
    throw new Error('No secure random source. Call setRandomSource() at app start.');
  }
  return c.getRandomValues(bytes);
};

/** React Native has no global crypto: the app injects expo-crypto's getRandomValues here. */
export function setRandomSource(fn: RandomFill): void {
  fillRandom = fn;
}

let lastMs = 0;
let seq = 0;

export function uuidv7(now: number = Date.now()): string {
  const bytes = fillRandom(new Uint8Array(16));
  // Keep ids monotonic within the same millisecond on one device.
  if (now <= lastMs) {
    seq = (seq + 1) & 0xfff;
    if (seq === 0) lastMs += 1;
    now = lastMs;
  } else {
    lastMs = now;
    seq = bytes[6] & 0x0f;
  }
  const ms = BigInt(now);
  bytes[0] = Number((ms >> 40n) & 0xffn);
  bytes[1] = Number((ms >> 32n) & 0xffn);
  bytes[2] = Number((ms >> 24n) & 0xffn);
  bytes[3] = Number((ms >> 16n) & 0xffn);
  bytes[4] = Number((ms >> 8n) & 0xffn);
  bytes[5] = Number(ms & 0xffn);
  bytes[6] = 0x70 | ((seq >> 8) & 0x0f);
  bytes[7] = seq & 0xff;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Device-scoped human document number, e.g. ORD-K3-00042. Unique without server coordination. */
export function docNumber(prefix: string, deviceCode: string, counter: number): string {
  return `${prefix}-${deviceCode}-${String(counter).padStart(5, '0')}`;
}
