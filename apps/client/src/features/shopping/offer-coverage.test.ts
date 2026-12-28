import type { ShoppingIngredient, StorePrice, Unit } from "@forkcast/core/contracts";
import { changeBasket, emptyBasket, extraSource, readBasket, summarize } from "./basket";
import { packLabel } from "./display";
import {
  createSuggestionReview,
  manualPrice,
  rankOffers,
  resolveOffer,
  withSavedConversion,
} from "./price";

const ingredient: ShoppingIngredient = {
  id: "93338bb8-aa21-44d2-8d74-5075f241f63c",
  label: "Miso",
  finnishName: "miso",
  categoryKey: null,
  aisleOrder: null,
  conversions: [],
};
const units: Unit[] = [
  { id: "g", dimension: "mass", toBase: 1, system: "metric", aliases: [] },
  { id: "packet", dimension: "count", toBase: 1, system: null, aliases: [] },
];
const complete: StorePrice = {
  source: "s-kaupat",
  productId: "300g",
  name: "Miso",
  unit: "g",
  size: 300,
  priceCents: 250,
  currency: "EUR",
  approximate: false,
  loose: false,
  depositCents: 0,
  perUnit: { unitId: "packet", amount: 200 },
  gramsPerPiece: null,
  storeName: "test",
  storeId: "123456789",
  observedAt: "2026-12-27T00:00:00.000Z",
};
const partial: StorePrice = {
  ...complete,
  productId: "100g",
  name: "Small miso",
  size: 100,
  priceCents: 150,
  perUnit: undefined,
};
const grams = extraSource("100 g de miso", "extra:1", ingredient);
const packet = extraSource("1 sachet de miso", "extra:2", ingredient);
const sample = {
  ...emptyBasket(),
  sources: [grams, packet],
  units,
  prices: { [ingredient.id]: complete },
};

it.each([false, true])(
  "ranks only fully priced offers and requests the missing equivalence, reversed=%s",
  (reversed) => {
    const basket = { ...sample, sources: reversed ? [packet, grams] : [grams, packet] };
    const item = summarize(basket).items[0];
    if (!item) throw new Error("Missing group");
    expect(
      rankOffers(basket, item, [partial, complete]).map(({ quote }) => quote?.purchaseCents),
    ).toEqual([250, null]);
    expect(resolveOffer(basket, item, partial, null)).toMatchObject({
      missingUnit: "packet",
      quote: { costCents: null, purchaseCents: null },
    });
    expect(resolveOffer(basket, item, partial, "200").quote).toMatchObject({
      purchaseCents: 450,
      quantity: 300,
      packs: 3,
    });
  },
);
it("flags a partially convertible suggestion even when the first row is priced", () => {
  const basket = { ...sample, prices: {} };
  const preview = createSuggestionReview(
    basket,
    [ingredient.id],
    [{ ingredientId: ingredient.id, price: partial }],
  )([]);
  expect(preview.choices).toMatchObject([
    { requiresConversion: true, selected: false, item: { purchaseCents: null } },
  ]);
  expect(preview.selection).toHaveLength(0);
});
it("omits quantities at home and unrelated rows from a new offer", () => {
  const basket = {
    ...sample,
    prices: {},
    sources: [...sample.sources, extraSource("1 orange", "extra:3", null)],
  };
  const part = summarize(basket).items.find((i) => i.unit === "packet");
  if (!part) throw new Error("Missing packet");
  const next = changeBasket(basket, { kind: "home", item: part });
  const item = summarize(next).items.find((i) => !i.home && i.ingredientId === ingredient.id);
  if (!item) throw new Error("Missing purchase");
  expect(resolveOffer(next, item, partial, null).quote).toMatchObject({
    purchaseCents: 150,
    quantity: 100,
  });
});

it("keeps a confirmed piece price through a reload and combines half fruits back on the list", () => {
  const lemon = { ...ingredient, label: "Citron", finnishName: "sitruuna" };
  const price: StorePrice = {
    ...partial,
    productId: "2005023400002",
    name: "Coop sitruuna",
    storeId: "552105918",
    storeName: "Alepa Kamppi",
    size: 1000,
    priceCents: 329,
    loose: true,
    gramsPerPiece: 215,
    approximate: true,
  };
  const first = { ...emptyBasket(), sources: [extraSource("1/2 citron", "extra:a", lemon)] };
  const half = summarize(first).items[0];
  if (!half) throw new Error("Missing first half");
  const basket = changeBasket(changeBasket(first, { kind: "home", item: half }), {
    kind: "add",
    source: extraSource("1/2 citron", "extra:b", lemon),
    units: [],
  });
  const review = createSuggestionReview(
    basket,
    [lemon.id],
    [{ ingredientId: lemon.id, price, needsConfirmation: true }],
  );
  expect(review([]).selection).toHaveLength(0);
  const accepted = review([lemon.id]);
  expect(accepted.quote).toMatchObject({ shoppingCount: 1, purchaseCents: 71 });
  expect(accepted.quote.items[0]).toMatchObject({
    home: false,
    costCents: 35,
    packs: 1,
    surplus: 107.5,
  });
  expect(packLabel(price)).toContain("215 g / pièce");
  const saved = changeBasket(basket, { kind: "suggestions", prices: accepted.chosen });
  const restored = readBasket(JSON.stringify(saved));
  expect(summarize(restored)).toEqual(accepted.quote);
  const inStock = summarize(restored).items.find((i) => i.home);
  if (!inStock) throw new Error("Lost stock marker");
  const combined = summarize(changeBasket(restored, { kind: "home", item: inStock }));
  expect(combined.items).toMatchObject([
    { home: false, costCents: 71, purchaseCents: 71, quantity: 215, packs: 1, surplus: 0 },
  ]);
});

it("retains a packet conversion for a price refresh only when the product and format agree", () => {
  const item = summarize(sample).items[0];
  if (!item) throw new Error("Missing miso");
  const refreshed = { ...complete, perUnit: undefined, priceCents: 320 };
  const resized = { ...refreshed, size: 600, priceCents: 290 };
  const otherBranch = { ...refreshed, storeId: "552105918" };
  const ranked = rankOffers(sample, item, [resized, otherBranch, refreshed]);
  expect(ranked.map(({ quote }) => quote?.purchaseCents)).toEqual([320, null, null]);
  expect(ranked.map(({ price }) => price.perUnit)).toEqual([
    complete.perUnit,
    undefined,
    undefined,
  ]);
});

it("limits manual conversions to the same shop, sale mode and quantity", () => {
  const saved = manualPrice("Miso", "300", "3,99", "g", false, "");
  const updated = manualPrice("Miso", "300", "4", "g", false, "Prix saisi");
  if (!saved || !updated) throw new Error("Missing manual price");
  const prior = { ...saved, perUnit: complete.perUnit };
  expect(withSavedConversion(updated, prior).perUnit).toEqual(complete.perUnit);
  for (const patch of [{ storeName: "Local" }, { loose: true }, { size: 100 }]) {
    expect(withSavedConversion({ ...updated, ...patch }, prior).perUnit).toBeUndefined();
  }
});
