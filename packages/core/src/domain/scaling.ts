import type { UnitDimension } from "../contracts/catalog";

interface ScalableQuantity {
  readonly quantityMin: number | null;
  readonly quantityMax: number | null;
}

/** The unit fields display rounding depends on. A line without a unit counts things. */
export interface RoundingUnit {
  readonly dimension: UnitDimension;
  readonly system: string | null;
  readonly toBase: number;
}

const assertFactor = (factor: number): void => {
  if (!Number.isFinite(factor) || factor <= 0) {
    throw new RangeError(`Scaling factor must be a positive finite number, got ${factor}`);
  }
};

/** Factor from the recipe's servings to the wanted ones. Unknown servings do not scale. */
export const servingsFactor = (recipeServings: number | null, wanted: number): number => {
  assertFactor(wanted);
  if (recipeServings === null) return 1;
  assertFactor(recipeServings);
  const factor = wanted / recipeServings;
  assertFactor(factor);
  return factor;
};

/** Multiplies both ends of a range. A null quantity ("to taste") stays null. */
export const scaleLine = <L extends ScalableQuantity>(line: L, factor: number): L => {
  assertFactor(factor);
  return {
    ...line,
    quantityMin: line.quantityMin === null ? null : line.quantityMin * factor,
    quantityMax: line.quantityMax === null ? null : line.quantityMax * factor,
  };
};

const clean = (value: number): number => {
  const rounded = Number(value.toFixed(6));
  return rounded === 0 && value > 0 ? value : rounded;
};

const roundTo = (value: number, step: number): number => clean(Math.round(value / step) * step);

/** Step for a quantity in g or ml: finer for small amounts, coarser for large ones. */
const baseStep = (base: number): number => {
  if (base < 1) return 0.05;
  if (base < 10) return 0.5;
  if (base < 100) return 1;
  if (base < 1000) return 5;
  return 10;
};

const roundMetric = (value: number, toBase: number): number => {
  const base = value * toBase;
  if (base < 0.1) return Number(value.toPrecision(3));
  const rounded = roundTo(base, baseStep(base));
  if (rounded > 0) return clean(rounded / toBase);
  return Number(value.toPrecision(1));
};

const CULINARY_FRACTIONS: readonly { readonly value: number; readonly glyph: string }[] = [
  { value: 0.125, glyph: "⅛" },
  { value: 0.25, glyph: "¼" },
  { value: 1 / 3, glyph: "⅓" },
  { value: 0.375, glyph: "⅜" },
  { value: 0.5, glyph: "½" },
  { value: 0.625, glyph: "⅝" },
  { value: 2 / 3, glyph: "⅔" },
  { value: 0.75, glyph: "¾" },
  { value: 0.875, glyph: "⅞" },
];

const CULINARY_FRACTION_TOLERANCE = 0.005;

const matchCulinaryFraction = (
  frac: number,
  tolerance = CULINARY_FRACTION_TOLERANCE,
): { readonly value: number; readonly glyph: string } | null => {
  let best: { readonly value: number; readonly glyph: string } | null = null;
  let bestDiff = tolerance;
  for (const entry of CULINARY_FRACTIONS) {
    const diff = Math.abs(frac - entry.value);
    if (diff <= bestDiff) {
      bestDiff = diff;
      best = entry;
    }
  }
  return best;
};

/**
 * Preserves exact thirds (⅓, ⅔) and eighths (⅛, ⅜, ⅝, ⅞) when already present,
 * otherwise rounds to quarters below 10 (¼, ½, ¾) and whole numbers above. Never rounds to 0.
 */
const roundFraction = (value: number): number => {
  if (value >= 10) return Math.round(value);
  const whole = Math.trunc(value);
  const frac = clean(value - whole);
  const exactCommon = matchCulinaryFraction(frac, CULINARY_FRACTION_TOLERANCE);
  if (exactCommon !== null) {
    return clean(whole + exactCommon.value);
  }
  // Rounding near a third or an eighth must not reverse the endpoints of a range.
  let rounded = roundTo(value, 0.25);
  for (const entry of CULINARY_FRACTIONS) {
    const boundary = whole + entry.value;
    if (value < boundary && rounded > boundary) rounded = boundary;
    if (value > boundary && rounded < boundary) rounded = boundary;
  }
  return clean(rounded);
};

const isPowerOfTen = (value: number): boolean => {
  if (value <= 0 || !Number.isFinite(value)) return false;
  const log = Math.log10(value);
  return Math.abs(Math.round(log) - log) < 1e-9;
};

/**
 * Rounds a scaled quantity for display. When `factor === 1` (original serving count), preserves
 * the exact base quantity without distortion. Metric SI mass and volume (mg, g, kg, ml, cl, dl, l)
 * round on their g or ml value; counts, spoons (including metric 5/15 ml spoons), cups and units
 * without a system preserve thirds/eighths and round other scaled values to quarters.
 */
export const roundForDisplay = (
  value: number,
  unit: RoundingUnit | null,
  factor?: number,
): number => {
  if (value <= 0 || !Number.isFinite(value)) return value;
  if (factor === 1) return clean(value);
  const metricDecimal =
    unit !== null &&
    unit.system === "metric" &&
    (unit.dimension === "mass" || unit.dimension === "volume") &&
    isPowerOfTen(unit.toBase);
  if (metricDecimal) return roundMetric(value, unit.toBase);
  if (value < 0.125) {
    if (factor === undefined && (unit === null || unit.dimension === "count")) return 0.25;
    return clean(value);
  }
  return roundFraction(value);
};

/** Renders a quantity, with ⅛, ¼, ⅓, ⅜, ½, ⅝, ⅔, ¾, ⅞ glyphs for common culinary fractions. */
export const formatQuantity = (value: number): string => {
  if (!Number.isFinite(value)) return String(value);
  const whole = Math.trunc(value);
  const frac = clean(value - whole);
  const match = frac > 0 ? matchCulinaryFraction(frac, 0.002) : null;
  if (match === null) return String(clean(value));
  return whole === 0 ? match.glyph : `${whole}${match.glyph}`;
};
