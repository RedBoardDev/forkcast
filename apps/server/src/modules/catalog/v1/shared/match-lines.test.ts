import { buildCatalogIndex, buildShoppingList, parseNaturalQuery } from "@forkcast/core/domain";
import { describe, expect, it, vi } from "vitest";
import { fakeDb } from "../../../../app/test-support";
import { catalogId, normalizeName } from "../domain/catalog-id";
import { findUnits } from "../routes/list-units/db-access";
import { findTrgmCandidatesBatch } from "../routes/match-ingredients/db-access";
import { readCatalogSeed } from "../seed/seed-files";
import { loadCatalogIngredients } from "./catalog-index/db-access";
import { matchIngredientLines } from "./match-lines";

vi.mock("../routes/match-ingredients/db-access", () => ({
  findTrgmCandidatesBatch: vi.fn(),
}));

vi.mock("./catalog-index/db-access", () => ({ loadCatalogIngredients: vi.fn() }));
vi.mock("../routes/list-units/db-access", () => ({ findUnits: vi.fn() }));

const seed = readCatalogSeed();
const id = (key: string) => catalogId("ingredient", key);
const ingredients = seed.ingredients.map((i) => ({
  ...i,
  origin: "seed",
  status: "active",
  locked: false,
  id: id(i.key),
  parentId: i.parentKey ? id(i.parentKey) : null,
  idf: 1,
  aliases: i.aliases.map((a) => ({ ...a, nameNorm: normalizeName(a.name) })),
}));
const match = (language: string, lines: string[]) => {
  vi.mocked(loadCatalogIngredients).mockResolvedValue(ingredients);
  vi.mocked(findUnits).mockResolvedValue([...seed.units]);
  vi.mocked(findTrgmCandidatesBatch).mockResolvedValue(new Map());
  return matchIngredientLines(fakeDb(), { lines, language });
};

describe("ingredient names from recipe imports", () => {
  it.each([
    ["fr", "4 belles tranches de pain", "bread", "slice", 4],
    ["fr", "1 petit oignon", "onion", null, 1],
    ["fr", "Farine : 250g", "flour", "g", 250],
    ["en", "6 large eggs", "egg", null, 6],
    ["en", "4 medium carrots (chopped (2 cups))", "carrot", null, 4],
    ["en", "1 medium yellow onion (chopped)", "onion", null, 1],
    ["en", "25g parmesan finely grated", "parmesan", "g", 25],
    ["en", "3 garlic cloves (minced)", "garlic", "clove", 3],
    ["en", "1 large cauliflower", "cauliflower", null, 1],
    ["en", "1 (28-ounce) can fire-roasted crushed tomatoes", "canned_tomatoes", "can", 1],
    ["fi", "2 valkosipulinkynttä hienonnettuna", "garlic", "clove", 2],
    ["fi", "2 dl maitoa", "milk", "dl", 2],
  ] as const)("maps %s %s without fuzzy matching", async (lang, raw, key, unitId, quantityMin) => {
    const [item] = await match(lang, [raw]);
    expect(item).toMatchObject({
      bestMatchId: id(key),
      matchStatus: "matched",
      unitId,
      quantityMin,
    });
  });
  it("retains substitutions, restrictions and ambiguous names for review", async () => {
    for (const item of await match("fr", [
      "crème fraîche",
      "lait ou crème",
      "lait (sans lactose)",
      "milk/cream",
      "200 g de lait de chanvre fumé",
      "butter (vegan)",
      "2 dl maitoa (tai kermaa)",
      "lait 豆",
    ])) {
      expect(item.bestMatchId, item.rawText).toBeNull();
    }
  });
  it("can query a named personal food in a non-Latin script", () => {
    const catalog = buildCatalogIndex([
      {
        id: "food",
        key: "user_food",
        categoryKey: null,
        parentId: null,
        idf: 1,
        aliases: [{ name: "納豆", nameNorm: "納豆", isPrimary: true, lang: "und" }],
      },
    ]);
    expect(parseNaturalQuery("納豆", catalog).includeIngredients).toMatchObject([{ id: "food" }]);
  });
  it("prices a batter across count, volume, store packs and reviewed recipe lines", async () => {
    const lines = (
      await match("fr", ["Farine : 250 g", "3 œufs", "50 cl de lait", "40 g de beurre"])
    ).map((item, i) => ({
      ...item,
      id: String(i),
      ingredientId: item.bestMatchId,
      name: item.nameText,
      estimated: false,
    }));
    const offers = new Map([
      [
        id("flour"),
        { productId: "flour", size: 2000, priceCents: 120, unit: "g" as const, loose: false },
      ],
      [
        id("egg"),
        { productId: "eggs", size: 10, priceCents: 200, unit: "piece" as const, loose: false },
      ],
      [
        id("milk"),
        { productId: "milk", size: 1000, priceCents: 100, unit: "ml" as const, loose: false },
      ],
      [
        id("butter"),
        { productId: "butter", size: 500, priceCents: 400, unit: "g" as const, loose: false },
      ],
    ]);
    const result = buildShoppingList({ lines, units: seed.units, offers, conversions: [] });
    expect(result).toMatchObject({ unpricedCount: 0, costCents: 157, purchaseCents: 820 });
  });
});

it("keeps purchasable variants separate across languages and links each one to its parent", async () => {
  const groups = [
    ["milk", "whole_milk", "1 l Lait entier", "whole milk", "täysmaitoa"],
    ["milk", "skim_milk", "lait écrémé", "skimmed milk", "rasvaton maito"],
    ["milk", "semi_skimmed_milk", "lait demi-écrémé", "semi-skimmed milk", "kevytmaitoa"],
    ["butter", "unsalted_butter", "beurre doux", "unsalted butter", "suolaamaton voi"],
    ["butter", "salted_butter", "beurre demi-sel", "salted butter", "normaalisuolainen voi"],
    [
      "potato",
      "waxy_potato",
      "2 kg Pomme de terre à chair ferme",
      "waxy potatoes",
      "kiinteitä perunoita",
    ],
    [
      "milk",
      "lactose_free_milk",
      "lait sans lactose",
      "lactose-free milk",
      "laktoositonta maitojuomaa",
    ],
    ["cream", "cooking_cream", "crème de cuisson", "cooking cream", "ruokakermaa"],
    [
      "lemon",
      "untreated_lemon",
      "citrons non traités",
      "untreated lemons",
      "käsittelemätön sitruuna",
    ],
    [
      "black_pepper",
      "black_peppercorn",
      "poivre noir en grains",
      "black peppercorns",
      "kokonainen mustapippuri",
    ],
  ] as const;
  for (const [lang, col] of [
    ["fr", 2],
    ["en", 3],
    ["fi", 4],
  ] as const) {
    const lines = await match(
      lang,
      groups.map((row) => row[col]),
    );
    for (const [index, [parent, key]] of groups.entries()) {
      const line = lines[index];
      expect(line?.bestMatchId, line?.rawText).toBe(id(key));
      expect(ingredients.find((i) => i.key === key)?.parentId).toBe(id(parent));
    }
  }
});
