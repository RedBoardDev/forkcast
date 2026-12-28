import {
  type Line,
  type RecipeView,
  type ShoppingIngredient,
  type ShoppingSnapshot,
  type ShoppingSource,
  type StorePrice,
  shoppingSnapshotSchema,
  type Unit,
} from "@forkcast/core/contracts";
import {
  canResolveSavedName,
  createShoppingCalculator,
  parseIngredientLine,
  type ShoppingItem,
  scaleLine,
  servingsFactor,
  shoppingPriceKey,
} from "@forkcast/core/domain";

export const emptyBasket = (): ShoppingSnapshot => ({
  sources: [],
  units: [],
  prices: {},
  checked: [],
  atHome: [],
  adjustments: {},
});

export const readBasket = (raw: string | null): ShoppingSnapshot => {
  if (!raw) return emptyBasket();
  try {
    const result = shoppingSnapshotSchema.safeParse(JSON.parse(raw));
    if (result.success) return result.data;
  } catch {}
  return emptyBasket();
};

export const lookupLine = (line: Line) => {
  const resolve = canResolveSavedName(line);
  return {
    ingredientId: line.matchStatus === "manual" || resolve ? line.ingredientId : null,
    matchStatus: line.matchStatus,
    name: resolve ? line.nameText : "",
  };
};

export const recipeSource = (
  recipe: Pick<RecipeView, "id" | "title" | "servings" | "groups">,
  servings: number | null,
  metadata: readonly (ShoppingIngredient | null)[],
): ShoppingSource => {
  const factor = servingsFactor(recipe.servings, servings ?? recipe.servings ?? 1);
  return {
    id: recipe.id,
    title: recipe.title,
    servings: recipe.servings === null ? null : (servings ?? recipe.servings),
    lines: recipe.groups
      .flatMap((group) => group.lines)
      .map((line, i) => {
        const resolved = metadata[i] ?? null;
        const name = line.nameText.trim() || line.rawText;
        // A missing catalog response cannot verify an old auto-linked product.
        const ingredientId =
          line.matchStatus === "manual"
            ? line.ingredientId
            : canResolveSavedName(line)
              ? (resolved?.id ?? null)
              : null;
        const ingredient = resolved?.id === ingredientId ? resolved : null;
        const id = JSON.stringify([recipe.id, line.key, ingredientId ?? name]);
        return scaleLine(
          {
            id,
            name,
            ingredientId,
            ingredient,
            estimated: line.qtyOrigin === "estimated",
            optional: line.optional,
            unitId: line.unitId,
            unitRaw: line.unitRaw,
            quantityMin: line.quantityMin,
            quantityMax: line.quantityMax,
            packSize: line.packSize,
            packUnitId: line.packUnitId,
          },
          factor,
        );
      }),
  };
};

export const extraSource = (
  text: string,
  id: string,
  ingredient: ShoppingIngredient | null,
): ShoppingSource => {
  const line = parseIngredientLine(text, { language: "fr" });
  const name = line.nameText || text;
  return {
    id,
    title: text,
    servings: null,
    lines: [
      {
        id,
        name,
        ingredientId: ingredient?.id ?? null,
        ingredient,
        estimated: line.qtyOrigin === "estimated",
        optional: false,
        unitId: line.unitId,
        unitRaw: line.unitRaw,
        quantityMin: line.quantityMin,
        quantityMax: line.quantityMax,
        packSize: line.packSize,
        packUnitId: line.packUnitId,
      },
    ],
  };
};

export const priceKey = (item: ShoppingItem) => item.ingredientId ?? item.key;
const needKey = (item: ShoppingItem) => JSON.stringify([item.key, item.quantity, item.unit]);
const checkKey = (item: ShoppingItem) =>
  JSON.stringify([needKey(item), item.productId, item.packs]);

type SourceLine = ShoppingSource["lines"][number];
export type Adjustment = NonNullable<ShoppingSnapshot["adjustments"]>[string];

export const adjustmentKey = (source: ShoppingSource, line: SourceLine) =>
  JSON.stringify([
    line.id,
    source.servings,
    line.name,
    line.quantityMin,
    line.quantityMax,
    line.unitId,
    line.unitRaw,
    line.packSize,
    line.packUnitId,
  ]);

const stockKey = (line: SourceLine) =>
  JSON.stringify([
    "stock",
    line.id,
    line.quantityMin,
    line.quantityMax,
    line.unitId,
    line.unitRaw,
    line.packSize,
    line.packUnitId,
  ]);

const adjustedLine = (line: SourceLine, amount: Adjustment | undefined): SourceLine =>
  amount
    ? {
        ...line,
        quantityMin: amount.quantity,
        quantityMax: null,
        unitId: amount.unit,
        unitRaw: null,
        packSize: null,
        packUnitId: null,
        estimated: true,
      }
    : line;

const createPartition = () => {
  const lines: SourceLine[] = [];
  const pricedTogether = new Map<string, SourceLine[]>();
  const add = (line: SourceLine) => {
    lines.push(line);
    if (line.quantityMin === null && line.quantityMax === null) return;
    const key = shoppingPriceKey(line);
    const group = pricedTogether.get(key);
    if (group) group.push(line);
    else pricedTogether.set(key, [line]);
  };
  return { lines, pricedTogether, add };
};

const prepareBasket = (basket: ShoppingSnapshot) => {
  const atHome = new Set(basket.atHome);
  const ingredients = new Map<string, ShoppingIngredient>();
  const sourceByLine = new Map<string, ShoppingSource>();
  const stockKeys = new Map<string, string>();
  const onList = createPartition();
  const inStock = createPartition();
  for (const source of basket.sources) {
    for (const original of source.lines) {
      const line = adjustedLine(original, basket.adjustments?.[adjustmentKey(source, original)]);
      const key = stockKey(line);
      stockKeys.set(line.id, key);
      sourceByLine.set(line.id, source);
      if (line.ingredient) ingredients.set(line.ingredient.id, line.ingredient);
      // Stock must stay separate even if an offer joins previously incompatible units.
      const partition = atHome.has(key) ? inStock : onList;
      partition.add(line);
    }
  }
  const conversions = [...ingredients.values()].flatMap((i) =>
    i.conversions.map((c) => ({ ...c, ingredientId: i.id })),
  );
  return {
    onList,
    inStock,
    atHome,
    sourceByLine,
    stockKeys,
    ingredients,
    calculate: createShoppingCalculator({ units: basket.units, conversions }),
  };
};

export const createBasketCalculator = (basket: ShoppingSnapshot) => {
  const { onList, inStock, atHome, sourceByLine, stockKeys, ingredients, calculate } =
    prepareBasket(basket);
  const checked = new Set(basket.checked);
  return (prices: ShoppingSnapshot["prices"] = basket.prices) => {
    const offers = new Map(Object.entries(prices));
    const decorate = (item: ShoppingItem, partition: ReturnType<typeof createPartition>) => {
      const key = priceKey(item);
      const home = partition === inStock || atHome.has(needKey(item));
      const sources = new Set<ShoppingSource>();
      const homeKeys: string[] = [];
      for (const id of item.lineIds) {
        const source = sourceByLine.get(id);
        if (source) sources.add(source);
        const marker = stockKeys.get(id);
        if (marker) homeKeys.push(marker);
      }
      return {
        ...item,
        homeKeys,
        home,
        ingredient: item.ingredientId ? ingredients.get(item.ingredientId) : undefined,
        price: prices[key],
        priceLines: partition.pricedTogether.get(key) ?? [],
        sources: [...sources],
        done: !home && checked.has(checkKey(item)),
      };
    };
    const list = calculate(onList.lines, offers);
    const stock = calculate(inStock.lines, offers);
    const items = [
      ...list.items.map((item) => decorate(item, onList)),
      ...stock.items.map((item) => decorate(item, inStock)),
    ].sort(
      (a, b) =>
        Number(a.home) - Number(b.home) ||
        (a.ingredient?.aisleOrder ?? 999) - (b.ingredient?.aisleOrder ?? 999),
    );
    const shopping = items.filter((item) => !item.home);
    return {
      costCents: list.costCents + stock.costCents,
      unpricedCount: list.unpricedCount + stock.unpricedCount,
      items,
      purchaseCents: shopping.reduce((sum, i) => sum + (i.purchaseCents ?? 0), 0),
      missingPurchases: shopping.filter((i) => i.purchaseCents === null).length,
      shoppingCount: shopping.length,
      doneCount: shopping.filter((i) => i.done).length,
    };
  };
};
export const summarize = (basket: ShoppingSnapshot) => createBasketCalculator(basket)();
export type BasketSummary = ReturnType<typeof summarize>;
export type BasketItem = BasketSummary["items"][number];

type Action =
  | { kind: "add"; source: ShoppingSource; units: Unit[] }
  | { kind: "remove"; id: string }
  | { kind: "clear" }
  | { kind: "check"; item: ShoppingItem }
  | { kind: "home"; item: BasketItem }
  | { kind: "suggestions"; prices: Record<string, StorePrice> }
  | { kind: "amount"; key: string; amount: Adjustment | null }
  | { kind: "price"; key: string; price: StorePrice | null };

const toggle = (keys: string[], key: string) =>
  keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key];

export const retainPrices = (prices: ShoppingSnapshot["prices"], sources: ShoppingSource[]) => {
  const extras = new Set(
    sources.flatMap((s) => (s.id.startsWith("extra:") ? [`line:${s.id}`] : [])),
  );
  return Object.fromEntries(
    Object.entries(prices).filter(([id]) => !id.startsWith("line:extra:") || extras.has(id)),
  );
};

export const changeBasket = (basket: ShoppingSnapshot, action: Action): ShoppingSnapshot => {
  let next = { ...basket };
  switch (action.kind) {
    case "add":
      next.sources = [...basket.sources.filter((s) => s.id !== action.source.id), action.source];
      if (action.units.length) next.units = action.units;
      break;
    case "remove": {
      const removed = basket.sources.find((s) => s.id === action.id);
      next.sources = basket.sources.filter((s) => s.id !== action.id);
      if (removed?.id.startsWith("extra:") && basket.adjustments) {
        next.adjustments = { ...basket.adjustments };
        for (const line of removed.lines) delete next.adjustments[adjustmentKey(removed, line)];
      }
      break;
    }
    case "amount": {
      next.adjustments = { ...basket.adjustments };
      if (action.amount) next.adjustments[action.key] = action.amount;
      else delete next.adjustments[action.key];
      break;
    }
    case "clear":
      next = { ...emptyBasket(), prices: basket.prices };
      break;
    case "check":
      return { ...basket, checked: toggle(basket.checked, checkKey(action.item)) };
    case "home":
      next.atHome = action.item.home
        ? basket.atHome.filter(
            (key) => !action.item.homeKeys.includes(key) && key !== needKey(action.item),
          )
        : [...basket.atHome, ...action.item.homeKeys];
      break;
    case "suggestions":
      next.prices = { ...action.prices, ...basket.prices };
      break;
    case "price": {
      next.prices = { ...basket.prices };
      if (action.price) next.prices[action.key] = action.price;
      else delete next.prices[action.key];
      break;
    }
  }
  if (action.kind === "remove" || action.kind === "clear") {
    next.prices = retainPrices(next.prices, next.sources);
  }
  const { items } = summarize(next);
  next.checked = items.filter((i) => i.done).map(checkKey);
  next.atHome = items.flatMap((i) => (i.home ? i.homeKeys : []));
  return next;
};
