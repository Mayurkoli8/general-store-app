/**
 * Quantities are stored as integers in the variant's base unit (g, ml or pcs).
 * 1.5 kg is stored as 1500. This avoids floating-point drift in the stock ledger.
 */
export type BaseUnit = 'g' | 'ml' | 'pcs';
export type Dimension = 'MASS' | 'VOLUME' | 'COUNT';

export interface UnitDef {
  code: string;
  dimension: Dimension;
  /** How many base units one of this unit is. */
  factor: number;
}

export const GLOBAL_UNITS: Record<string, UnitDef> = {
  g: { code: 'g', dimension: 'MASS', factor: 1 },
  kg: { code: 'kg', dimension: 'MASS', factor: 1000 },
  quintal: { code: 'quintal', dimension: 'MASS', factor: 100_000 },
  ml: { code: 'ml', dimension: 'VOLUME', factor: 1 },
  l: { code: 'l', dimension: 'VOLUME', factor: 1000 },
  pcs: { code: 'pcs', dimension: 'COUNT', factor: 1 },
  dozen: { code: 'dozen', dimension: 'COUNT', factor: 12 },
};

export const BASE_DIMENSION: Record<BaseUnit, Dimension> = { g: 'MASS', ml: 'VOLUME', pcs: 'COUNT' };

/** Product-specific packaging units, e.g. { box: 24, bag: 25 } for a variant whose base unit is pcs. */
export type VariantConversions = Record<string, number>;

export class UnitError extends Error {}

export function unitFactor(unit: string, baseUnit: BaseUnit, conversions: VariantConversions = {}): number {
  if (conversions[unit] != null) return conversions[unit];
  const def = GLOBAL_UNITS[unit];
  if (!def) throw new UnitError(`Unknown unit "${unit}"`);
  if (def.dimension !== BASE_DIMENSION[baseUnit]) {
    throw new UnitError(`Cannot convert ${unit} to ${baseUnit}`);
  }
  return def.factor;
}

/** Units a user may pick for a variant, largest first (kg before g). */
export function unitsFor(baseUnit: BaseUnit, conversions: VariantConversions = {}): string[] {
  const dim = BASE_DIMENSION[baseUnit];
  const global = Object.values(GLOBAL_UNITS)
    .filter((u) => u.dimension === dim && u.code !== 'quintal')
    .sort((a, b) => b.factor - a.factor)
    .map((u) => u.code);
  return [...Object.keys(conversions), ...global];
}

export function toBase(qty: number, unit: string, baseUnit: BaseUnit, conversions?: VariantConversions): number {
  if (!Number.isFinite(qty)) throw new UnitError('Quantity must be a number');
  return Math.round(qty * unitFactor(unit, baseUnit, conversions));
}

export function fromBase(qtyBase: number, unit: string, baseUnit: BaseUnit, conversions?: VariantConversions): number {
  return qtyBase / unitFactor(unit, baseUnit, conversions);
}

function trim(n: number, maxDecimals: number): string {
  return Number(n.toFixed(maxDecimals)).toString();
}

/** Human display in the most natural unit: 1500 g → "1.5 kg", 500 g → "500 g", 5000 ml → "5 L". */
export function formatQty(qtyBase: number, baseUnit: BaseUnit): string {
  const sign = qtyBase < 0 ? '-' : '';
  const a = Math.abs(qtyBase);
  switch (baseUnit) {
    case 'g':
      return a >= 1000 ? `${sign}${trim(a / 1000, 3)} kg` : `${sign}${a} g`;
    case 'ml':
      return a >= 1000 ? `${sign}${trim(a / 1000, 3)} L` : `${sign}${a} ml`;
    case 'pcs':
      return `${sign}${a} pcs`;
  }
}

/** Default unit to show in entry forms: kg for mass, L for volume, pcs for counts. */
export function defaultEntryUnit(baseUnit: BaseUnit): string {
  return baseUnit === 'g' ? 'kg' : baseUnit === 'ml' ? 'l' : 'pcs';
}
