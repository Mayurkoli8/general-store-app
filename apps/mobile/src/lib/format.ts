import { formatINR, formatQty, type BaseUnit } from '@mm/core';
import i18n from './i18n';

export const inr = (paise: number | null | undefined) => formatINR(paise ?? 0);
export const qty = (base: number, unit: BaseUnit | string) => formatQty(base, unit as BaseUnit);

/** Local midnight as ISO, for "today" figures. */
export function dayStartIso(d = new Date()): string {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x.toISOString();
}

export function todayDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "5 min ago" in the app language. Hermes has no Intl.RelativeTimeFormat, so this is done by hand. */
export function relTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return i18n.t('time.justNow');
  if (mins < 60) return i18n.t('time.minAgo', { count: mins });
  if (mins < 60 * 24) return i18n.t('time.hrAgo', { count: Math.round(mins / 60) });
  return i18n.t('time.dayAgo', { count: Math.round(mins / 1440) });
}

// Dates are formatted by hand: Hermes' Intl support for mr/hi locales is incomplete on some devices.
const MONTHS: Record<string, string[]> = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  mr: ['जाने', 'फेब्रु', 'मार्च', 'एप्रि', 'मे', 'जून', 'जुलै', 'ऑग', 'सप्टें', 'ऑक्टो', 'नोव्हें', 'डिसें'],
  hi: ['जन', 'फ़र', 'मार्च', 'अप्रै', 'मई', 'जून', 'जुला', 'अग', 'सित', 'अक्टू', 'नव', 'दिस'],
};

export function shortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getDate()} ${(MONTHS[i18n.language] ?? MONTHS.en)[d.getMonth()]}`;
}

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const h = d.getHours();
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${shortDate(iso)}, ${hh}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

/** Product display name: local-language name first when the app is in that language. */
export function productName(name: string, nameLocal: Record<string, string> | string | null | undefined): string {
  const local = typeof nameLocal === 'string' ? safeJson(nameLocal) : nameLocal;
  const l = local?.[i18n.language];
  return l ? `${l} · ${name}` : name;
}

function safeJson(s: string): Record<string, string> | null {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

/** "175.5" → 17550 paise. Returns null for empty/invalid. */
export function parseRupees(s: string): number | null {
  const n = Number(s.replace(/[,₹\s]/g, ''));
  return s.trim() === '' || !Number.isFinite(n) ? null : Math.round(n * 100);
}

export function parseNumber(s: string): number | null {
  const n = Number(s.replace(/[,\s]/g, ''));
  return s.trim() === '' || !Number.isFinite(n) ? null : n;
}
