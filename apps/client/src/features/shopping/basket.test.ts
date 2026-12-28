import type { Line, ShoppingIngredient, Unit } from "@forkcast/core/contracts";
import {
  adjustmentKey,
  changeBasket,
  emptyBasket,
  extraSource,
  lookupLine,
  priceKey,
  readBasket,
  recipeSource,
  summarize,
} from "./basket";
import { createSuggestionReview, manualPrice, quoteItem, rankOffers } from "./price";

const ingredient: ShoppingIngredient = {
  id: "93338bb8-aa21-44d2-8d74-5075f241f63c",
  label: "Poulet",
  categoryKey: "meat",
  aisleOrder: 40,
  finnishName: "broileri",
  conversions: [],
};
const units: Unit[] = [
  { id: "g", dimension: "mass", toBase: 1, system: "metric", aliases: [] },
  { id: "packet", dimension: "count", toBase: 1, system: null, aliases: [] },
];
const line: Line = {
  key: "line",
  nameText: "poulet",
  rawText: "600 g poulet",
  note: null,
  quantityMin: 600,
  quantityMax: null,
  unitId: "g",
  unitRaw: null,
  packSize: null,
  packUnitId: null,
  qtyOrigin: "source",
  optional: false,
  ingredientId: null,
  matchStatus: "unmatched",
  matchConfidence: null,
};
const source = (id: string, n = 1) =>
  recipeSource(
    { id, title: "Poulet rôti", servings: 2, groups: [{ key: "g", title: null, lines: [line] }] },
    n,
    [ingredient],
  );
const offer = manualPrice("Poulet", "600", "5,99", "g", false, "Mon magasin");
const priced = changeBasket(emptyBasket(), { kind: "price", key: ingredient.id, price: offer });
const one = changeBasket(priced, { kind: "add", source: source("one"), units });
const item = (basket: typeof one) => {
  const first = summarize(basket).items[0];
  if (!first) throw new Error("Missing shopping item");
  return first;
};
describe("shopping from the library", () => {
  it("scales portions and rounds only after aggregating recipes", () => {
    expect(item(one)).toMatchObject({
      quantity: 300,
      purchaseCents: 599,
      costCents: 300,
      surplus: 300,
    });
    const two = changeBasket(one, { kind: "add", source: source("two"), units });
    expect(item(two)).toMatchObject({
      quantity: 600,
      purchaseCents: 599,
      costCents: 599,
      surplus: 0,
    });
    expect(item(two).sources).toHaveLength(2);
    expect(changeBasket(two, { kind: "remove", id: "two" })).toEqual(one);
  });
  it("updates the recipe in place, resetting a check when the need changes", () => {
    const done = changeBasket(one, { kind: "check", item: item(one) });
    expect(summarize(done).doneCount).toBe(1);
    const replaced = changeBasket(done, { kind: "add", source: source("one", 3), units });
    expect(replaced.sources).toHaveLength(1);
    expect(item(replaced)).toMatchObject({ quantity: 900, done: false, packs: 2 });
  });
  it("separates pantry, purchase and consumption", () => {
    const home = changeBasket(one, { kind: "home", item: item(one) });
    expect(summarize(home)).toMatchObject({ costCents: 300, purchaseCents: 0, shoppingCount: 0 });
    expect(changeBasket(home, { kind: "home", item: item(home) })).toEqual(one);
  });
  it("persists choices without keeping removed shopping lines", () => {
    expect(readBasket(JSON.stringify(one))).toEqual(one);
    expect(readBasket("{")).toEqual(emptyBasket());
    expect(readBasket('{"sources":[1]}')).toEqual(emptyBasket());
    expect(changeBasket(one, { kind: "clear" })).toEqual(priced);
  });
  it("supports a personal packet weight without altering other units", () => {
    const source = extraSource("1 sachet de sucre vanillé", "extra:1", null);
    const basket = changeBasket(emptyBasket(), { kind: "add", source, units });
    const price = manualPrice("Sucre vanillé", "100", "2,50", "g", false, "");
    if (!price) throw new Error("Invalid price");
    expect(quoteItem(basket, item(basket), price)?.costCents).toBeNull();
    expect(
      quoteItem(basket, item(basket), { ...price, perUnit: { unitId: "packet", amount: 8 } }),
    ).toMatchObject({ costCents: 20, estimated: true, purchaseCents: 250 });
  });
  it("does not collapse free text or apply one product to unrelated lines", () => {
    const basket = {
      ...emptyBasket(),
      units,
      sources: [
        extraSource("300 g de seitan", "a", null),
        extraSource("300 g de seitan", "b", null),
      ],
    };
    const result = summarize(
      changeBasket(basket, { kind: "price", key: priceKey(item(basket)), price: offer }),
    );
    expect(result.items).toHaveLength(2);
    expect(result.unpricedCount).toBe(1);
    expect(lookupLine({ ...line, matchStatus: "ambiguous" }).name).toBe("");
    expect(lookupLine({ ...line, note: "ou du tofu" }).name).toBe("");
  });
  it("rejects fractional pieces and malformed prices", () => {
    for (const p of ["0", "-1", "1.234", "1e4", "junk"])
      expect(manualPrice("X", "4", p, "piece", false, "")).toBeNull();
    expect(manualPrice("X", "3.5", "2", "piece", false, "")).toBeNull();
  });
});

describe("local quantity estimates", () => {
  const recipe = source("first");
  const missing = { ...recipe, lines: recipe.lines.map((l) => ({ ...l, quantityMin: null })) };
  const target = missing.lines[0];
  if (!target) throw new Error("Missing test line");
  const key = adjustmentKey(missing, target);
  const base = changeBasket(priced, { kind: "add", source: missing, units });
  const fixed = changeBasket(base, { kind: "amount", key, amount: { quantity: 300, unit: "g" } });
  it("scopes an estimate to the original line and servings, without editing the saved recipe", () => {
    expect(item(base).quantity).toBeNull();
    expect(item(readBasket(JSON.stringify(fixed)))).toMatchObject({
      quantity: 300,
      costCents: 300,
      purchaseCents: 599,
      estimated: true,
    });
    expect(
      item(changeBasket(fixed, { kind: "add", source: { ...missing, servings: 3 }, units }))
        .quantity,
    ).toBeNull();
    expect(item(changeBasket(fixed, { kind: "amount", key, amount: null })).quantity).toBeNull();
    expect(target.quantityMin).toBeNull();
    expect(
      item(changeBasket(fixed, { kind: "add", source: source("second"), units })),
    ).toMatchObject({ packs: 1, quantity: 600, purchaseCents: 599, surplus: 0 });
  });
  it("never relinks a manual removal, but accepts preparation notes", () => {
    expect(lookupLine({ ...line, matchStatus: "manual" }).name).toBe("");
    expect(lookupLine({ ...line, note: "coupé en dés" }).name).toBe("poulet");
  });
  it("ranks whole packs with deposits, and requires positive confirmation for every name-only offer", () => {
    if (!offer) throw new Error("Missing test offer");
    const noPrice = { ...one, prices: {} };
    const offers = [
      { ...offer, productId: "cheap-per-unit", priceCents: 400, size: 1250 },
      { ...offer, productId: "cheap-at-checkout", priceCents: 245, size: 300 },
      { ...offer, productId: "deposit", priceCents: 240, size: 300, depositCents: 20 },
    ];
    expect(rankOffers(noPrice, item(noPrice), offers).map((x) => x.price.productId)).toEqual([
      "cheap-at-checkout",
      "deposit",
      "cheap-per-unit",
    ]);
    const matches = [
      { ingredientId: ingredient.id, price: offer, needsConfirmation: true as const },
    ];
    const review = createSuggestionReview(noPrice, [ingredient.id], matches);
    expect(review([]).chosen).toEqual({});
    expect(review([]).quote.missingPurchases).toBe(1);
    expect(review([ingredient.id]).quote.purchaseCents).toBe(599);
    expect(
      createSuggestionReview(
        noPrice,
        [ingredient.id],
        [{ ingredientId: ingredient.id, price: offer }],
      )([]).quote.costCents,
    ).toBe(300);
  });
});

it("preserves the amount at home when another unit joins the price and rounds only the remaining purchase", () => {
  if (!offer) throw new Error("Missing test offer");
  const portions = extraSource("2 pièces de poulet", "extra:pieces", ingredient);
  const piece = {
    ...portions,
    lines: portions.lines.map((l) => ({ ...l, quantityMin: 2, unitId: "piece", unitRaw: null })),
  };
  const base = changeBasket(emptyBasket(), { kind: "add", source: piece, units });
  const held = changeBasket(base, { kind: "home", item: item(base) });
  const both = changeBasket(held, { kind: "add", source: source("meal"), units });
  const result = changeBasket(both, {
    kind: "price",
    key: ingredient.id,
    price: { ...offer, gramsPerPiece: 200 },
  });
  expect(summarize(result)).toMatchObject({
    purchaseCents: 599,
    costCents: 699,
    shoppingCount: 1,
    items: [
      { quantity: 300, home: false, packs: 1 },
      { quantity: 400, home: true },
    ],
  });
  const stock = summarize(result).items.find((row) => row.home);
  if (!stock) throw new Error("Missing stock");
  const buyAll = changeBasket(result, { kind: "home", item: stock });
  expect(summarize(buyAll)).toMatchObject({
    purchaseCents: 1198,
    items: [{ quantity: 700, packs: 2, home: false }],
  });
});
