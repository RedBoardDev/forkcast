import {
  buildShoppingList,
  createIngredientAliases,
  normalizeIngredientAlias,
  parseIngredientLine,
  resolveIngredientIds,
  type ShoppingOffer,
} from "@forkcast/core/domain";
import { expect, it } from "vitest";
import { catalogId, readCatalogSeed } from "../../catalog/exposed";
import { suggestedProducts } from "./s-kaupat-products";

it("prices six crêpe ingredients from the recorded public pack prices", () => {
  const seed = readCatalogSeed();
  const ingredients = new Map(seed.ingredients.map((i) => [i.key, i]));
  const offers = new Map<string, ShoppingOffer>();
  const conversions = seed.ingredients.flatMap((i) =>
    i.conversions.map((c) => ({ ...c, ingredientId: catalogId("ingredient", i.key) })),
  );
  const measures = [
    ["flour", "250 g de farine", "g", 2000, 119],
    ["milk", "50 cl de lait", "ml", 1000, 85],
    ["egg", "3 œufs", "piece", 10, 198],
    ["sugar", "50 g de sucre", "g", 1000, 169],
    ["vanilla_sugar", "1 sachet de sucre vanillé", "g", 40, 145],
    ["salt", "1 pincée de sel", "g", 1000, 149],
  ] as const;
  const lines = measures.map(([key, raw, unit, size, priceCents]) => {
    const line = parseIngredientLine(raw, { language: "fr", units: seed.units });
    const ingredientId = catalogId("ingredient", key);
    const productId = suggestedProducts.get(ingredientId);
    if (!productId) throw new Error("Missing reference product");
    expect(ingredients.get(key)?.aliases.some((a) => a.name === line.nameText)).toBe(true);
    offers.set(ingredientId, { productId, size, unit, priceCents, loose: false });
    return { ...line, id: key, name: line.nameText, ingredientId, estimated: false };
  });
  const list = buildShoppingList({ lines, units: seed.units, conversions, offers });
  expect(list).toMatchObject({ costCents: 153, purchaseCents: 865, unpricedCount: 0 });
  expect(list.items.map((i) => i.costCents)).toEqual([15, 43, 59, 8, 27, 1]);
  expect(list.items.filter((i) => i.estimated).map((i) => i.name)).toEqual([
    "sucre vanillé",
    "sel",
  ]);
});

it("keeps the gratin's waxy potatoes and whole milk separate from generic offers", () => {
  const seed = readCatalogSeed();
  const catalog = createIngredientAliases("fr");
  for (const i of seed.ingredients) {
    for (const a of i.aliases)
      catalog.add(normalizeIngredientAlias(a.name), a.lang, catalogId("ingredient", i.key));
  }
  const lines = ["2 kg de pommes de terre à chair ferme", "1 l de lait entier"].map((raw, i) => {
    const line = parseIngredientLine(raw, { language: "fr", units: seed.units });
    const ids = resolveIngredientIds(line.nameText, catalog.get);
    expect(ids).toHaveLength(1);
    return {
      ...line,
      id: String(i),
      name: line.nameText,
      ingredientId: ids[0] ?? null,
      estimated: false,
    };
  });
  const prices = new Map<string, ShoppingOffer>([
    [
      "6414894501224",
      { productId: "6414894501224", size: 2000, unit: "g", loose: false, priceCents: 159 },
    ],
    [
      "6415712506117",
      { productId: "6415712506117", size: 1000, unit: "ml", loose: false, priceCents: 139 },
    ],
  ]);
  const offers = new Map<string, ShoppingOffer>();
  for (const line of lines) {
    const id = line.ingredientId;
    const offer = id ? prices.get(suggestedProducts.get(id) ?? "") : undefined;
    if (!id || !offer) throw new Error("Missing specific offer");
    offers.set(id, offer);
  }
  expect(buildShoppingList({ lines, units: seed.units, conversions: [], offers })).toMatchObject({
    unpricedCount: 0,
    costCents: 298,
    purchaseCents: 298,
  });
});
