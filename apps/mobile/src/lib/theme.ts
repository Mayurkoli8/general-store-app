/** High-contrast, sunlight-readable palette (docs/03-UX-SPEC.md §0). */
export const colors = {
  bg: '#FFFBF5',
  card: '#FFFFFF',
  text: '#1F2937',
  muted: '#6B7280',
  border: '#E7DCCB',
  primary: '#B45309', // turmeric
  primaryDark: '#92400E',
  primarySoft: '#FEF3C7',
  danger: '#B91C1C', // chilli
  dangerSoft: '#FEE2E2',
  success: '#15803D', // leaf
  successSoft: '#DCFCE7',
  warn: '#A16207',
  warnSoft: '#FEF9C3',
  info: '#1D4ED8',
};

export const space = (n: number) => n * 4;

export const type = {
  title: { fontSize: 22, fontWeight: '700' as const, color: colors.text },
  h2: { fontSize: 18, fontWeight: '700' as const, color: colors.text },
  body: { fontSize: 17, color: colors.text },
  label: { fontSize: 15, color: colors.muted },
  number: { fontSize: 20, fontWeight: '600' as const, color: colors.text },
  small: { fontSize: 13, color: colors.muted },
};

const DEFAULT_BRAND = { primary: colors.primary, primaryDark: colors.primaryDark, primarySoft: colors.primarySoft };

function mix(hex: string, target: number, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.round(c + (target - c) * amount));
  return '#' + ch.map((c) => c.toString(16).padStart(2, '0')).join('');
}

/**
 * Applies the client's brand colour (set by the provider in the admin site). Components read `colors`
 * at render time, so the root re-mounts with the new palette. Invalid or missing colour → default turmeric.
 */
export function applyBrand(hex: string | null | undefined): void {
  if (hex && /^#[0-9a-fA-F]{6}$/.test(hex)) {
    colors.primary = hex;
    colors.primaryDark = mix(hex, 0, 0.25);
    colors.primarySoft = mix(hex, 255, 0.88);
  } else {
    Object.assign(colors, DEFAULT_BRAND);
  }
}
