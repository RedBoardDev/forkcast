import type { Pantry, PantryNeed, Unit } from "../contracts";
import {
  refineIngredientId,
  resolveIngredientIds,
  savedIngredientNeedsReview,
} from "./ingredient-names";
import { scaleLine, servingsFactor } from "./scaling";
import { type CatalogIndex, normalizeIngredientAlias } from "./search";
import {
  createQuantityReader,
  type ShoppingConversion,
  type ShoppingLine,
  type ShoppingUnit,
} from "./shopping";

type Measured = ReturnType<ReturnType<typeof createQuantityReader>>;
interface Stock {
  amounts: Measured[];
  priority: boolean;
}
interface Need {
  name: string;
  alternatives: readonly string[];
  amounts: Measured[];
}
interface Recipe {
  servings: number | null;
  lines: readonly (ShoppingLine & {
    optional: boolean;
    note?: string | null;
    matchStatus?: string;
  })[];
}

const resolveFood = (name: string, catalog: CatalogIndex) => {
  const label = normalizeIngredientAlias(name);
  const candidates = resolveIngredientIds(label, (form) => catalog.aliasToIds.get(form));
  if (candidates.length === 1 && candidates[0]) return { id: candidates[0], alternatives: [] };
  return { id: `text:${label}`, alternatives: candidates };
};

const total = (amounts: Measured[], unit: ShoppingUnit) => {
  let sum = 0;
  for (const amount of amounts) {
    if (!amount) return null;
    const quantity = amount.unit === unit ? amount.quantity : unit === "g" ? amount.grams : null;
    if (quantity === null) return null;
    sum += quantity;
  }
  return sum;
};
const compareAmounts = (
  need: Measured[],
  stock: Measured[],
): Pick<PantryNeed, "status" | "shortfall"> => {
  const kind = need[0]?.unit;
  const same =
    (kind === "ml" || kind === "piece") && [...need, ...stock].every((q) => q?.unit === kind);
  const unit = same ? kind : "g";
  const wanted = total(need, unit);
  const have = total(stock, unit);
  if (wanted === null || have === null) return { status: "check", shortfall: null };
  const difference = wanted - have;
  if (difference <= 1e-6) return { status: "enough", shortfall: null };
  return {
    status: "short",
    shortfall: { unit, quantity: Math.ceil((difference - 1e-9) * 100) / 100 },
  };
};

export const createPantryMatcher = (
  pantry: Pantry,
  catalog: CatalogIndex,
  units: readonly Unit[],
  conversions: readonly ShoppingConversion[],
) => {
  const measure = createQuantityReader(units, conversions);
  const available = new Map<string, Stock>();
  const possible = new Set<string>();
  for (const item of pantry.items) {
    const { id, alternatives } = resolveFood(item.name, catalog);
    for (const candidate of alternatives) possible.add(candidate);
    const stock = available.get(id) ?? { amounts: [], priority: false };
    stock.amounts.push(
      measure({
        id,
        ingredientId: id,
        name: item.name,
        unitId: item.unit,
        unitRaw: null,
        quantityMin: item.quantity,
        quantityMax: null,
        packSize: null,
        packUnitId: null,
        estimated: true,
      }),
    );
    stock.priority ||= item.priority;
    available.set(id, stock);
  }
  return (recipe: Recipe): PantryNeed[] => {
    const required = new Map<string, Need>();
    const pending: PantryNeed[] = [];
    const factor = servingsFactor(recipe.servings, pantry.servings ?? recipe.servings ?? 1);
    for (const line of recipe.lines) {
      if (line.optional && !pantry.includeOptional) continue;
      if (savedIngredientNeedsReview(line)) {
        // A possible overlap can prompt a check, never claim stock or its priority.
        const { id, alternatives } = resolveFood(line.name, catalog);
        const overlap =
          available.has(id) || possible.has(id) || alternatives.some((key) => available.has(key));
        pending.push({
          name: line.name,
          status: overlap ? "check" : "missing",
          priority: false,
          shortfall: null,
        });
        continue;
      }
      const savedId = refineIngredientId(
        line,
        line.name,
        (form) => catalog.aliasToIds.get(form),
        catalog.byId,
      );
      const { id, alternatives } = savedId
        ? { id: savedId, alternatives: [] }
        : resolveFood(line.name, catalog);
      const need = required.get(id) ?? {
        name: catalog.byId.get(id)?.primaryName ?? line.name,
        alternatives,
        amounts: [],
      };
      need.amounts.push(measure(scaleLine({ ...line, ingredientId: id }, factor)));
      required.set(id, need);
    }
    const unknownScale = pantry.servings !== null && recipe.servings === null;
    const result: PantryNeed[] = [];
    for (const [id, need] of required) {
      const stock = available.get(id);
      const entry = catalog.byId.get(id);
      if (!stock) {
        // A parent is a useful suggestion, never proof that two foods are interchangeable.
        const related = entry ? [...entry.descendantIds, ...entry.ancestorIds] : need.alternatives;
        const relative =
          possible.has(id) || related.some((k) => available.has(k) && !required.has(k));
        result.push({
          name: need.name,
          status: relative ? "check" : "missing",
          priority: false,
          shortfall: relative || unknownScale ? null : compareAmounts(need.amounts, []).shortfall,
        });
        continue;
      }
      const comparison =
        unknownScale || need.alternatives.length > 0
          ? { status: "check" as const, shortfall: null }
          : compareAmounts(need.amounts, stock.amounts);
      result.push({ name: need.name, priority: stock.priority, ...comparison });
    }
    return result.concat(pending);
  };
};

export const hasAllIngredients = (needs: readonly PantryNeed[]) =>
  needs.length > 0 && needs.every((need) => need.status === "enough");

export const pantryScore = (needs: readonly PantryNeed[], readyOnly = false): number | null => {
  if (readyOnly && !hasAllIngredients(needs)) return null;
  let points = 0;
  let priority = 0;
  let gaps = 0;
  for (const need of needs) {
    if (need.status === "missing") {
      gaps++;
      continue;
    }
    if (need.priority) priority++;
    points += need.status === "enough" ? 1 : need.status === "check" ? 0.6 : 0.35;
    if (need.status === "short") gaps++;
  }
  if (!points) return null;
  const coverage = points / needs.length;
  return (
    (gaps === 0 ? 2 : 0) + coverage * 5 + Math.min(priority, 3) * 1.5 + Math.min(points, 8) * 0.1
  );
};
