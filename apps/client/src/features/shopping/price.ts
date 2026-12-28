import type { ShoppingSnapshot, StorePrice, suggestStoreProducts } from "@forkcast/core/contracts";
import { createShoppingCalculator, type ShoppingItem } from "@forkcast/core/domain";
import { type BasketItem, createBasketCalculator, priceKey } from "./basket";

export const decimal = (text: string) => {
  const trimmed = text.trim();
  if (!/^\d{1,7}(?:[.,]\d{1,4})?$/.test(trimmed)) return null;
  const n = Number(trimmed.replace(",", "."));
  return n > 0 ? n : null;
};

export const manualPrice = (
  name: string,
  amount: string,
  price: string,
  unit: StorePrice["unit"],
  loose: boolean,
  shop: string,
  storeId = "manual",
): StorePrice | null => {
  const size = decimal(amount);
  const euros = decimal(price);
  if (
    size === null ||
    euros === null ||
    !/^\d+(?:[.,]\d{1,2})?$/.test(price.trim()) ||
    (unit === "piece" && !Number.isInteger(size))
  )
    return null;
  return {
    productId: JSON.stringify(["manual", name, unit, size, loose, shop]),
    name: name.slice(0, 400),
    size,
    unit,
    priceCents: Math.round(euros * 100),
    loose,
    currency: "EUR",
    approximate: false,
    gramsPerPiece: null,
    depositCents: 0,
    source: "manual",
    storeId,
    storeName: shop.trim() || "Prix saisi",
    observedAt: new Date().toISOString(),
  };
};

// A new SKU can split a merged row. The first unconvertible group takes
// precedence over all partial prices, regardless of recipe insertion order.
const quoteForGroups = (groups: readonly ShoppingItem[]) => {
  let gap: ShoppingItem | undefined;
  for (const group of groups) {
    if (group.costCents !== null && group.purchaseCents !== null) continue;
    if (!gap || (group.unit ?? "") < (gap.unit ?? "")) gap = group;
  }
  return gap ?? groups[0];
};

const createItemQuote = (basket: ShoppingSnapshot, item: BasketItem) => {
  const ingredient = item.ingredient;
  const conversions =
    ingredient?.conversions.map((c) => ({ ...c, ingredientId: ingredient.id })) ?? [];
  const calculate = createShoppingCalculator({ units: basket.units, conversions });
  const key = priceKey(item);
  return (price: StorePrice) => {
    const groups = calculate(item.priceLines, new Map([[key, price]])).items;
    return quoteForGroups(groups);
  };
};

export const quoteItem = (basket: ShoppingSnapshot, item: BasketItem, price: StorePrice) =>
  createItemQuote(basket, item)(price);

export const resolveOffer = (
  basket: ShoppingSnapshot,
  item: BasketItem,
  selected: StorePrice | null,
  ratio: string | null,
) => {
  if (!selected || item.quantity === null)
    return { resolved: null, quote: undefined, missingUnit: null, ratioText: "" };
  const evaluate = createItemQuote(basket, item);
  const plain = selected.perUnit ? { ...selected, perUnit: undefined } : selected;
  const baseline = evaluate(plain);
  const missingUnit = baseline?.costCents === null ? baseline.unit : null;
  const canConvert =
    missingUnit && (missingUnit === "piece" || basket.units.some((u) => u.id === missingUnit));
  const stored = selected.perUnit;
  const reuse = stored && stored.unitId !== missingUnit ? evaluate(selected) : undefined;
  if (!canConvert || reuse?.costCents != null) {
    return {
      resolved: selected,
      quote: reuse ?? baseline,
      missingUnit: null,
      ratioText: "",
    };
  }
  const ratioText = ratio ?? (stored?.unitId === missingUnit ? String(stored.amount) : "");
  const amount = decimal(ratioText);
  const resolved = amount ? { ...selected, perUnit: { unitId: missingUnit, amount } } : plain;
  return { resolved, quote: amount ? evaluate(resolved) : baseline, missingUnit, ratioText };
};

export const withSavedConversion = (offer: StorePrice, previous?: StorePrice): StorePrice => {
  if (
    !previous?.perUnit ||
    offer.perUnit ||
    previous.source !== offer.source ||
    previous.storeId !== offer.storeId ||
    previous.unit !== offer.unit ||
    previous.size !== offer.size ||
    previous.loose !== offer.loose
  )
    return offer;
  // Manual prices are already scoped to one ingredient and may have no branch id.
  const sameProduct =
    offer.source === "manual"
      ? previous.storeName === offer.storeName
      : previous.productId === offer.productId;
  return sameProduct ? { ...offer, perUnit: previous.perUnit } : offer;
};

export const rankOffers = (
  basket: ShoppingSnapshot,
  item: BasketItem,
  offers: readonly StorePrice[],
) => {
  const previous = item.price;
  const evaluate = createItemQuote(basket, item);
  const cost = (n: number | null | undefined) => n ?? Number.MAX_SAFE_INTEGER;
  return offers
    .map((offer) => {
      const price = withSavedConversion(offer, previous);
      return { price, quote: evaluate(price) };
    })
    .sort(
      (a, b) =>
        cost(a.quote?.purchaseCents) - cost(b.quote?.purchaseCents) ||
        cost(a.quote?.costCents) - cost(b.quote?.costCents),
    );
};

export const createSuggestionReview = (
  basket: ShoppingSnapshot,
  ids: readonly string[],
  matches: ReturnType<typeof suggestStoreProducts.response.parse>["items"],
) => {
  const eligible = new Set(ids);
  const candidates = new Map(
    matches
      .filter((m) => eligible.has(m.ingredientId) && !basket.prices[m.ingredientId])
      .map((m) => [m.ingredientId, m]),
  );
  const prices = Object.fromEntries([...candidates].map(([id, m]) => [id, m.price]));
  const calculate = createBasketCalculator(basket);
  const preview = calculate({ ...prices, ...basket.prices });
  const byId = new Map<string, ShoppingItem[]>();
  for (const item of preview.items) {
    const id = item.ingredientId;
    if (!id || item.home || item.quantity === null || !candidates.has(id)) continue;
    const group = byId.get(id);
    if (group) group.push(item);
    else byId.set(id, [item]);
  }
  const proposals = [...candidates.values()].flatMap(
    ({ ingredientId: id, price, needsConfirmation }) => {
      const item = quoteForGroups(byId.get(id) ?? []);
      if (!item) return [];
      const requiresConversion = item.costCents === null;
      const confirm = !!needsConfirmation || requiresConversion;
      return [
        {
          id,
          item,
          price,
          needsConfirmation,
          requiresConversion,
          selected: !confirm,
        },
      ];
    },
  );
  return (toggled: readonly string[]) => {
    const touched = new Set(toggled);
    const choices = proposals.map((c) => (touched.has(c.id) ? { ...c, selected: !c.selected } : c));
    const selection = choices.filter((c) => c.selected);
    const chosen = Object.fromEntries(selection.map((c) => [c.id, c.price]));
    const quote =
      selection.length === candidates.size ? preview : calculate({ ...chosen, ...basket.prices });

    return { choices, selection, chosen, quote };
  };
};
