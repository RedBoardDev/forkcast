import type { Unit } from "../contracts/catalog";
import type { StorePrice } from "../contracts/shopping";

export type ShoppingUnit = StorePrice["unit"];

export interface ShoppingOffer {
  readonly productId: string;
  readonly priceCents: number;
  readonly size: number;
  readonly unit: ShoppingUnit;
  /** A loose offer quotes a rate per reference amount. Produce can still be sold by the piece. */
  readonly loose: boolean;
  readonly perUnit?: StorePrice["perUnit"];
  readonly depositCents?: number;
  readonly approximate?: boolean;
  readonly gramsPerPiece?: number | null;
}

/** A recipe line whose quantities are already scaled to the wanted servings. */
export interface ShoppingLine {
  readonly id: string;
  readonly ingredientId: string | null;
  readonly name: string;
  readonly unitId: string | null;
  readonly unitRaw: string | null;
  readonly quantityMin: number | null;
  readonly quantityMax: number | null;
  readonly packSize: number | null;
  readonly packUnitId: string | null;
  readonly estimated: boolean;
}

export interface ShoppingConversion {
  readonly ingredientId: string;
  readonly unitId: string;
  readonly gramsPerUnit: number;
}

export interface ShoppingItem {
  /** `ingredient:<ingredientId>:<unit>` for a merged item, `line:<lineId>` for a line on its own. */
  readonly key: string;
  readonly ingredientId: string | null;
  readonly name: string;
  readonly unit: string | null;
  readonly quantity: number | null;
  readonly lineIds: string[];
  /** Share of the product the recipes use. */
  readonly costCents: number | null;
  /** Price paid at the store, whole packs included. */
  readonly purchaseCents: number | null;
  /** Number of indivisible packs or pieces. Null for continuous quantities and missing prices. */
  readonly packs: number | null;
  readonly surplus: number | null;
  readonly estimated: boolean;
  /** Set only when the offer priced this item. */
  readonly productId: string | null;
}

export interface ShoppingList {
  readonly items: ShoppingItem[];
  readonly costCents: number;
  readonly purchaseCents: number;
  readonly unpricedCount: number;
}

export interface ShoppingListInput {
  readonly lines: readonly ShoppingLine[];
  readonly units: readonly Unit[];
  readonly conversions: readonly ShoppingConversion[];
  /** Keyed by ingredient id, or by `line:<lineId>` for a line without an ingredient. */
  readonly offers: ReadonlyMap<string, ShoppingOffer>;
}

interface Measure {
  /** Amounts add up only within one kind: `g`, `ml`, or the id of a count unit. */
  readonly kind: string;
  /** In g, in ml, or a count. */
  readonly amount: number;
  readonly unitId: string;
  readonly toBase: number;
}

interface Group {
  readonly key: string;
  readonly ingredientId: string | null;
  readonly name: string;
  readonly kind: string | null;
  readonly offer: ShoppingOffer | null;
  readonly lineIds: Set<string>;
  amount: number | null;
  unit: string | null;
  toBase: number;
  estimated: boolean;
}

type ItemPrice = Pick<
  ShoppingItem,
  "costCents" | "purchaseCents" | "packs" | "surplus" | "productId"
>;

const PIECE = "piece";
const PACK_TOLERANCE = 1e-9;

const UNPRICED: ItemPrice = {
  costCents: null,
  purchaseCents: null,
  packs: null,
  surplus: null,
  productId: null,
};

const isPositive = (value: number | null): value is number =>
  value !== null && Number.isFinite(value) && value > 0;

/** Drops floating noise without turning a tiny amount into zero. */
const clean = (value: number): number => {
  const rounded = Number(value.toFixed(6));
  return rounded === 0 ? value : rounded;
};

const upperBound = (line: ShoppingLine): number | null => {
  const bounds = [line.quantityMin, line.quantityMax].filter(isPositive);
  return bounds.length === 0 ? null : Math.max(...bounds);
};

const isRange = (line: ShoppingLine): boolean =>
  line.quantityMax !== null && line.quantityMax !== line.quantityMin;

const measureIn = (unit: Unit, quantity: number): Measure => {
  if (unit.dimension === "mass" || unit.dimension === "volume") {
    const kind = unit.dimension === "mass" ? "g" : "ml";
    return { kind, amount: quantity * unit.toBase, unitId: unit.id, toBase: unit.toBase };
  }
  return { kind: unit.id, amount: quantity, unitId: unit.id, toBase: 1 };
};

/** Null when the unit or the pack is not understood well enough to add it to another line. */
const measureLine = (
  line: ShoppingLine,
  quantity: number,
  units: ReadonlyMap<string, Unit>,
): Measure | null => {
  const unit = line.unitId === null ? undefined : units.get(line.unitId);
  const isMeasured = unit?.dimension === "mass" || unit?.dimension === "volume";
  if (line.packSize !== null && !isMeasured) {
    const packUnit = line.packUnitId === null ? undefined : units.get(line.packUnitId);
    if (packUnit === undefined || !isPositive(line.packSize)) return null;
    return measureIn(packUnit, quantity * line.packSize);
  }
  if (unit !== undefined) return measureIn(unit, quantity);
  if (line.unitId === "g" || line.unitId === "ml" || line.unitId === PIECE)
    return { kind: line.unitId, amount: quantity, unitId: line.unitId, toBase: 1 };
  if (line.unitId !== null || line.unitRaw !== null) return null;
  return { kind: PIECE, amount: quantity, unitId: PIECE, toBase: 1 };
};

type GramsByUnit = ReadonlyMap<string, number>;

const NO_CONVERSIONS: GramsByUnit = new Map();

const indexConversions = (
  conversions: readonly ShoppingConversion[],
): ReadonlyMap<string, GramsByUnit> => {
  const index = new Map<string, Map<string, number>>();
  for (const { ingredientId, unitId, gramsPerUnit } of conversions) {
    if (!isPositive(gramsPerUnit)) continue;
    const grams = index.get(ingredientId) ?? new Map<string, number>();
    grams.set(unitId, gramsPerUnit);
    index.set(ingredientId, grams);
  }
  return index;
};

/** Prefers the `ml` conversion, then the largest unit, where rounding of the source weighs least. */
const gramsPerMillilitre = (
  grams: GramsByUnit,
  units: ReadonlyMap<string, Unit>,
): number | null => {
  const direct = grams.get("ml");
  if (direct !== undefined) return direct;
  let best: { readonly unit: Unit; readonly density: number } | null = null;
  for (const [unitId, gramsPerUnit] of grams) {
    const unit = units.get(unitId);
    if (unit?.dimension !== "volume") continue;
    const isBetter =
      best === null ||
      unit.toBase > best.unit.toBase ||
      (unit.toBase === best.unit.toBase && unit.id < best.unit.id);
    if (isBetter) best = { unit, density: gramsPerUnit / unit.toBase };
  }
  return best?.density ?? null;
};

/** Amount in the target unit, or null when no explicit conversion of the ingredient allows it. */
const convert = (
  measure: Measure,
  target: ShoppingUnit,
  grams: GramsByUnit,
  units: ReadonlyMap<string, Unit>,
  pieceWeight?: number | null,
): number | null => {
  if (measure.kind === target) return measure.amount;

  const gramsPer = (kind: string): number | null => {
    if (kind === "g") return 1;
    if (kind === PIECE && pieceWeight && isPositive(pieceWeight)) return pieceWeight;
    if (kind === "ml") return gramsPerMillilitre(grams, units);
    return grams.get(kind) ?? null;
  };
  const exact = measure.kind === "ml" ? grams.get(measure.unitId) : undefined;
  const from = exact === undefined ? gramsPer(measure.kind) : exact / measure.toBase;
  const to = gramsPer(target);
  return from === null || to === null ? null : (measure.amount * from) / to;
};

const convertForOffer = (
  measure: Measure,
  offer: ShoppingOffer,
  grams: GramsByUnit,
  units: ReadonlyMap<string, Unit>,
) => {
  if (measure.kind === offer.unit) return measure.amount;
  const ratio = offer.perUnit;
  if (ratio && isPositive(ratio.amount)) {
    if (ratio.unitId === measure.unitId) return (measure.amount / measure.toBase) * ratio.amount;
    const source = units.get(ratio.unitId);
    if (
      source &&
      ((source.dimension === "volume" && measure.kind === "ml") ||
        (source.dimension === "mass" && measure.kind === "g"))
    ) {
      return (measure.amount / source.toBase) * ratio.amount;
    }
  }
  return convert(measure, offer.unit, grams, units, offer.gramsPerPiece);
};

export const createQuantityReader = (
  unitRows: readonly Unit[],
  rows: readonly ShoppingConversion[],
) => {
  const units = new Map(unitRows.map((u) => [u.id, u]));
  const conversions = indexConversions(rows);
  return (line: ShoppingLine) => {
    const quantity = upperBound(line);
    const measure = quantity === null ? null : measureLine(line, quantity, units);
    if (!measure) return null;
    const grams = line.ingredientId ? conversions.get(line.ingredientId) : undefined;
    return {
      unit: measure.kind,
      quantity: measure.amount,
      grams: convert(measure, "g", grams ?? NO_CONVERSIONS, units),
    };
  };
};

const isValidOffer = (offer: ShoppingOffer): boolean =>
  Number.isSafeInteger(offer.priceCents) &&
  offer.priceCents > 0 &&
  isPositive(offer.size) &&
  Number.isSafeInteger(offer.depositCents ?? 0) &&
  (offer.depositCents ?? 0) >= 0 &&
  (!offer.loose || !offer.depositCents);

/** A used product never shows as free: anything under a cent costs one. */
const toCents = (value: number): number => Math.max(1, Math.round(clean(value)));

const packsFor = (ratio: number): number => {
  const nearest = Math.round(ratio);
  const isWhole = Math.abs(ratio - nearest) <= PACK_TOLERANCE * Math.max(1, ratio);
  return Math.max(1, isWhole ? nearest : Math.ceil(ratio));
};

// A price per kilogram and a minimum purchase of one fruit can coexist.
export const purchaseIncrement = (offer: ShoppingOffer): number | null => {
  if (!offer.loose) return offer.size;
  const weight = offer.gramsPerPiece;
  return offer.unit === "g" && weight && isPositive(weight) ? weight : null;
};

const priceAmount = (amount: number, offer: ShoppingOffer): ItemPrice => {
  const increment = purchaseIncrement(offer);
  const packs = increment === null ? null : packsFor(amount / increment);
  const bought = packs !== null && increment !== null ? packs * increment : amount;
  const costCents = toCents((amount / offer.size) * offer.priceCents);
  const purchaseCents =
    packs !== null && !offer.loose
      ? packs * (offer.priceCents + (offer.depositCents ?? 0))
      : toCents((bought / offer.size) * offer.priceCents);
  if (!Number.isSafeInteger(costCents) || !Number.isSafeInteger(purchaseCents)) return UNPRICED;
  const surplus = Math.max(0, clean(bought - amount));
  return { costCents, purchaseCents, packs, surplus, productId: offer.productId };
};

const toItem = (group: Group): ShoppingItem => {
  const { amount, offer } = group;
  return {
    key: group.key,
    ingredientId: group.ingredientId,
    name: group.name,
    unit: group.unit,
    quantity: amount === null ? null : clean(amount / group.toBase),
    lineIds: [...group.lineIds],
    estimated: group.estimated,
    ...(amount === null || offer === null ? UNPRICED : priceAmount(amount, offer)),
  };
};

export const shoppingPriceKey = (line: Pick<ShoppingLine, "id" | "ingredientId">) =>
  line.ingredientId ?? `line:${line.id}`;

const resolveLine = (
  line: ShoppingLine,
  candidate: ShoppingOffer | undefined,
  units: ReadonlyMap<string, Unit>,
  grams: GramsByUnit,
) => {
  const quantity = upperBound(line);
  const measure = quantity === null ? null : measureLine(line, quantity, units);
  const converted =
    measure && candidate && isValidOffer(candidate)
      ? convertForOffer(measure, candidate, grams, units)
      : null;
  const offer = converted === null ? null : (candidate ?? null);
  const kind = offer?.unit ?? measure?.kind ?? null;
  const key =
    line.ingredientId === null || kind === null
      ? `line:${line.id}`
      : `ingredient:${line.ingredientId}:${kind}`;
  return {
    key,
    kind,
    offer,
    amount: converted ?? measure?.amount ?? quantity,
    unit:
      offer?.unit ??
      measure?.unitId ??
      line.unitId ??
      line.unitRaw ??
      (quantity === null ? null : PIECE),
    toBase: offer ? 1 : (measure?.toBase ?? 1),
    estimated:
      line.estimated ||
      offer?.approximate === true ||
      isRange(line) ||
      (offer !== null && measure?.kind !== offer.unit),
  };
};

const addLine = (
  groups: Map<string, Group>,
  line: ShoppingLine,
  resolved: ReturnType<typeof resolveLine>,
) => {
  const { key, kind, amount, unit, estimated } = resolved;
  // The same line can appear twice when a meal is repeated.
  const id = JSON.stringify([key, kind, amount === null]);
  const group = groups.get(id);
  if (!group) {
    groups.set(id, {
      ...resolved,
      ingredientId: line.ingredientId,
      name: line.name,
      lineIds: new Set([line.id]),
    });
    return;
  }
  group.lineIds.add(line.id);
  if (group.amount !== null && amount !== null) group.amount += amount;
  group.estimated ||= estimated;
  if (group.unit !== unit) {
    group.unit = kind;
    group.toBase = 1;
  }
};

export const createShoppingCalculator = (
  input: Pick<ShoppingListInput, "units" | "conversions">,
) => {
  const units = new Map(input.units.map((unit) => [unit.id, unit]));
  const conversions = indexConversions(input.conversions);
  return (lines: readonly ShoppingLine[], offers: ShoppingListInput["offers"]): ShoppingList => {
    const groups = new Map<string, Group>();
    for (const line of lines) {
      const grams = line.ingredientId ? conversions.get(line.ingredientId) : undefined;
      const offer = offers.get(shoppingPriceKey(line));
      addLine(groups, line, resolveLine(line, offer, units, grams ?? NO_CONVERSIONS));
    }
    const items = [...groups.values()].map(toItem);
    return {
      items,
      costCents: items.reduce((sum, item) => sum + (item.costCents ?? 0), 0),
      purchaseCents: items.reduce((sum, item) => sum + (item.purchaseCents ?? 0), 0),
      unpricedCount: items.filter((i) => i.costCents === null).length,
    };
  };
};

/** @internal Single-use fixture helper. Reuse the calculator when pricing multiple recipes. */
export const buildShoppingList = (input: ShoppingListInput): ShoppingList =>
  createShoppingCalculator(input)(input.lines, input.offers);
