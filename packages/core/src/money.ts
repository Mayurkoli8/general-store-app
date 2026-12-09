import { type BaseUnit, type VariantConversions, unitFactor } from './units';

/** All money is integer paise. ₹175.50 → 17550. */
export type Paise = number;

export function rupeesToPaise(rupees: number): Paise {
  return Math.round(rupees * 100);
}

export function paiseToRupees(paise: Paise): number {
  return paise / 100;
}

/** Indian digit grouping: 123456789 → "12,34,56,789". */
function groupIndian(intPart: string): string {
  if (intPart.length <= 3) return intPart;
  const last3 = intPart.slice(-3);
  const rest = intPart.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${last3}`;
}

/** ₹4,500 · ₹1,23,456.50 · -₹200 */
export function formatINR(paise: Paise, opts: { decimals?: 'auto' | 'always' } = {}): string {
  const neg = paise < 0;
  const abs = Math.abs(Math.round(paise));
  const rupees = Math.floor(abs / 100);
  const p = abs % 100;
  const showDecimals = opts.decimals === 'always' || p !== 0;
  const body = groupIndian(String(rupees)) + (showDecimals ? '.' + String(p).padStart(2, '0') : '');
  return `${neg ? '-' : ''}₹${body}`;
}

/**
 * Line amount when the rate is quoted per entry unit (₹180 per kg) and the quantity is in base units (g).
 * 7 kg at ₹180/kg: lineTotal(7000, 18000, 'kg', 'g') = 126000 paise = ₹1,260.
 */
export function lineTotal(
  qtyBase: number,
  ratePaise: Paise,
  rateUnit: string,
  baseUnit: BaseUnit,
  conversions?: VariantConversions,
): Paise {
  const factor = unitFactor(rateUnit, baseUnit, conversions);
  return Math.round((qtyBase * ratePaise) / factor);
}

export function sumPaise(values: Paise[]): Paise {
  return values.reduce((a, b) => a + b, 0);
}
