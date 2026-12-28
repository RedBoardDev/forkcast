import { describe, expect, it } from "vitest";
import {
  buildCatalogIndex,
  buildPrefixTsQuery,
  deriveRecipeSearchSignals,
  matchCatalogIngredients,
  normalizeSearchText,
  parseNaturalQuery,
} from "./search";

const catalog = buildCatalogIndex(
  [
    {
      id: "ing-chicken",
      key: "chicken",
      parentId: null,
      categoryKey: "meat",
      idf: 2.1,
      aliases: [
        { lang: "fr", name: "Poulet", nameNorm: "poulet", isPrimary: true },
        { lang: "en", name: "Chicken", nameNorm: "chicken", isPrimary: true },
      ],
    },
    {
      id: "ing-zucchini",
      key: "zucchini",
      parentId: null,
      categoryKey: "produce",
      idf: 2.3,
      aliases: [
        { lang: "fr", name: "Courgette", nameNorm: "courgette", isPrimary: true },
        { lang: "fr", name: "Courgettes", nameNorm: "courgettes", isPrimary: false },
        { lang: "en", name: "Zucchini", nameNorm: "zucchini", isPrimary: true },
      ],
    },
    {
      id: "ing-cream",
      key: "cream",
      parentId: null,
      categoryKey: "dairy",
      idf: 1.8,
      aliases: [
        { lang: "fr", name: "Crème", nameNorm: "creme", isPrimary: true },
        { lang: "en", name: "Cream", nameNorm: "cream", isPrimary: true },
      ],
    },
    {
      id: "ing-coconut-milk",
      key: "coconut_milk",
      parentId: null,
      categoryKey: "pantry",
      idf: 2.4,
      aliases: [
        { lang: "fr", name: "Lait de coco", nameNorm: "lait de coco", isPrimary: true },
        { lang: "en", name: "Coconut milk", nameNorm: "coconut milk", isPrimary: true },
      ],
    },
    {
      id: "ing-milk",
      key: "milk",
      parentId: null,
      categoryKey: "dairy",
      idf: 1.5,
      aliases: [{ lang: "fr", name: "Lait", nameNorm: "lait", isPrimary: true }],
    },
  ],
  "fr",
);

describe("parseNaturalQuery", () => {
  it("understands a fridge question and leaves only the dish name for full text", () => {
    const parsed = parseNaturalQuery(
      "Qu’est-ce que je peux cuisiner avec des courgettes dans mon frigo ? Un risotto en 20 minutes max",
      catalog,
    );
    expect(parsed.includeIngredients.map((i) => i.key)).toEqual(["zucchini"]);
    expect(parsed.maxTotalMin).toBe(20);
    expect(parsed.residualTokens).toEqual(["risotto"]);
  });
  it("follows a list of exclusions, stops at a positive and gives exclusions precedence", () => {
    const parsed = parseNaturalQuery(
      "Il me reste du lait, sans lait, crème ni poulet mais avec des courgettes",
      catalog,
    );
    expect(parsed.excludeIngredients.map((i) => i.key)).toEqual(["milk", "cream", "chicken"]);
    expect(parsed.includeIngredients.map((i) => i.key)).toEqual(["zucchini"]);
    expect(parsed.residualTokens).toEqual([]);
  });
  it.each([
    ["un quart d’heure", 15],
    ["une demi-heure", 30],
    ["1h15", 75],
    ["20mn chrono", 20],
  ] as const)("reads %s in conversational requests", (duration, minutes) => {
    const parsed = parseNaturalQuery(
      `Une idée végé pas trop chère en ${duration} avec du lait de coco`,
      catalog,
    );
    expect(parsed.maxTotalMin).toBe(minutes);
    expect(parsed.dietFlags).toEqual(["vegetarian"]);
    expect(parsed.vibes).toContain("budget");
    expect(parsed.includeIngredients.map((i) => i.key)).toEqual(["coconut_milk"]);
    expect(parsed.residualTokens).toEqual([]);
  });
  it("parses compound French natural-language query with mood, time, ingredients and negation", () => {
    const parsed = parseNaturalQuery(
      "un truc rapide et réconfortant pour ce soir avec du poulet et des courgettes, sans crème",
      catalog,
    );
    expect(parsed.includeIngredients.map((i) => i.key)).toEqual(["chicken", "zucchini"]);
    expect(parsed.excludeIngredients.map((i) => i.key)).toEqual(["cream"]);
    expect(parsed.vibes).toContain("comfort");
    expect(parsed.isQuick).toBe(true);
    expect(parsed.maxTotalMin).toBe(30);
    expect(parsed.residualTokens).toEqual([]);
  });

  it("matches longest multi-word phrases before splitting tokens", () => {
    const parsed = parseNaturalQuery("curry lait de coco sans crème", catalog);
    expect(parsed.includeIngredients.map((i) => i.key)).toEqual(["coconut_milk"]);
    expect(parsed.excludeIngredients.map((i) => i.key)).toEqual(["cream"]);
  });

  it("does not confuse 'pas cher' with ingredient negation", () => {
    const parsed = parseNaturalQuery("plat pas cher < 20 min végétarien", catalog);
    expect(parsed.vibes).toContain("budget");
    expect(parsed.dietFlags).toContain("vegetarian");
    expect(parsed.maxTotalMin).toBe(20);
    expect(parsed.excludeIngredients).toEqual([]);
  });

  it("builds safe as-you-type prefix tsquery", () => {
    expect(buildPrefixTsQuery(["poulet", "courget"])).toBe("poulet & courget:*");
    expect(buildPrefixTsQuery([])).toBeNull();
  });
});

describe("deriveRecipeSearchSignals", () => {
  it("derives dietary flags and continuous vibe scores from ingredients and text", () => {
    const signals = deriveRecipeSearchSignals({
      title: "Dahl épicé aux lentilles corail",
      description: "Un plat mijoté réconfortant et économique.",
      cookMin: 30,
      totalMin: 40,
      ingredientCount: 6,
      tags: ["hiver"],
      directKeys: new Set(["red_lentil", "coconut_milk", "curry_powder", "ginger"]),
      expandedKeys: new Set(["legume", "red_lentil", "coconut_milk", "curry_powder", "ginger"]),
    });
    expect(signals.isVegetarian).toBe(true);
    expect(signals.isVegan).toBe(true);
    expect(signals.isDairyFree).toBe(true);
    expect(signals.isGlutenFree).toBe(true);
    expect(signals.seasonTags).toContain("winter");
    expect(signals.vibeScores.spicy).toBeGreaterThanOrEqual(0.4);
    expect(signals.vibeScores.comfort).toBeGreaterThanOrEqual(0.4);
    expect(signals.vibeScores.budget).toBeGreaterThanOrEqual(0.4);
  });

  it("refuses to assert free-from dietary flags when any ingredient is unresolved", () => {
    const signals = deriveRecipeSearchSignals({
      title: "Soupe mystère",
      description: null,
      cookMin: 20,
      totalMin: 25,
      ingredientCount: 2,
      unresolvedIngredientCount: 1,
      tags: [],
      directKeys: new Set(["tomato"]),
      expandedKeys: new Set(["tomato"]),
    });
    expect(signals.isVegetarian).toBe(false);
    expect(signals.isVegan).toBe(false);
    expect(signals.isDairyFree).toBe(false);
    expect(signals.isGlutenFree).toBe(false);
  });

  it("refuses to assert free-from dietary flags when a recipe has 0 ingredients", () => {
    const signals = deriveRecipeSearchSignals({
      title: "Titre seul sans ingrédients",
      description: null,
      cookMin: null,
      totalMin: null,
      ingredientCount: 0,
      unresolvedIngredientCount: 0,
      tags: [],
      directKeys: new Set(),
      expandedKeys: new Set(),
    });
    expect(signals.isVegetarian).toBe(false);
    expect(signals.isVegan).toBe(false);
    expect(signals.isDairyFree).toBe(false);
    expect(signals.isGlutenFree).toBe(false);
  });
});

describe("normalizeSearchText ligature folding", () => {
  it("folds œ, æ and ß before diacritic stripping", () => {
    expect(normalizeSearchText("œufs")).toBe("oeufs");
    expect(normalizeSearchText("Œufs")).toBe("oeufs");
    expect(normalizeSearchText("bœuf")).toBe("boeuf");
    expect(normalizeSearchText("æbleskiver")).toBe("aebleskiver");
    expect(normalizeSearchText("Æther")).toBe("aether");
    expect(normalizeSearchText("süß")).toBe("suss");
  });

  it("matches œufs identically to oeufs in catalog queries", () => {
    const eggCatalog = buildCatalogIndex(
      [
        {
          id: "ing-egg",
          key: "egg",
          parentId: null,
          categoryKey: "eggs",
          idf: 1.5,
          aliases: [
            { lang: "fr", name: "œuf", nameNorm: "oeuf", isPrimary: true },
            { lang: "fr", name: "œufs", nameNorm: "oeufs", isPrimary: false },
          ],
        },
      ],
      "fr",
    );
    const parsedLigature = parseNaturalQuery("omelette aux œufs", eggCatalog);
    const parsedAscii = parseNaturalQuery("omelette aux oeufs", eggCatalog);
    expect(parsedLigature.includeIngredients.map((i) => i.key)).toEqual(["egg"]);
    expect(parsedAscii.includeIngredients.map((i) => i.key)).toEqual(["egg"]);
  });
});

describe("matchCatalogIngredients deterministic ambiguity", () => {
  const bellPepper = {
    id: "ing-bell-pepper",
    key: "bell_pepper",
    parentId: null,
    categoryKey: "produce",
    idf: 1.8,
    aliases: [{ lang: "en", name: "pepper", nameNorm: "pepper", isPrimary: true }],
  };
  const blackPepper = {
    id: "ing-black-pepper",
    key: "black_pepper",
    parentId: null,
    categoryKey: "spices",
    idf: 1.2,
    aliases: [{ lang: "en", name: "pepper", nameNorm: "pepper", isPrimary: true }],
  };

  it("returns the same deterministic winner and exposes ambiguity regardless of input order", () => {
    const forward = buildCatalogIndex([bellPepper, blackPepper], "en");
    const reversed = buildCatalogIndex([blackPepper, bellPepper], "en");

    const m1 = matchCatalogIngredients(["pepper"], forward).matches[0];
    const m2 = matchCatalogIngredients(["pepper"], reversed).matches[0];

    expect(m1).toBeDefined();
    expect(m2).toEqual(m1);
    expect(m1?.key).toBe("bell_pepper");
    expect(m1?.ambiguous).toBe(true);
    expect(m1?.candidateIds).toEqual(["ing-bell-pepper", "ing-black-pepper"]);

    const unique = matchCatalogIngredients(["poulet"], catalog).matches[0];
    expect(unique?.ambiguous).toBe(false);
    expect(unique?.candidateIds).toEqual(["ing-chicken"]);
  });
});

describe("natural search boundaries", () => {
  it.each([
    ["sans crème avec du poulet", ["cream"], ["chicken"]],
    ["without cream with chicken", ["cream"], ["chicken"]],
    ["sans lait ni crème avec des courgettes", ["milk", "cream"], ["zucchini"]],
    ["no cream or coconut milk with chicken", ["cream", "coconut_milk"], ["chicken"]],
    ["poulet -lait de coco", ["coconut_milk"], ["chicken"]],
  ] as const)("keeps inclusions and exclusions distinct in %s", (query, excluded, included) => {
    const intent = parseNaturalQuery(query, catalog);
    expect(intent.excludeIngredients.map(({ key }) => key)).toEqual(excluded);
    expect(intent.includeIngredients.map(({ key }) => key)).toEqual(included);
    expect(intent.residualTokens).toEqual([]);
  });

  it.each(["moins de 1h30", "under 1 hour 30 min", "max 1 h 30 minutes"])(
    "consumes the full time limit in %s",
    (query) => {
      const intent = parseNaturalQuery(query, catalog);
      expect(intent.maxTotalMin).toBe(90);
      expect(intent.residualTokens).toEqual([]);
    },
  );

  it("keeps literal compound ingredients intact before parsing descriptors", () => {
    const ingredients = buildCatalogIndex(
      ["crème fraîche", "sucre"].map((name) => ({
        id: name,
        key: name,
        aliases: [{ lang: "fr", name, nameNorm: name, isPrimary: true }],
        idf: 1,
        parentId: null,
        categoryKey: null,
      })),
    );
    const intent = parseNaturalQuery("crème fraîche sans sucre", ingredients);
    expect(intent.includeIngredients.map(({ key }) => key)).toEqual(["crème fraîche"]);
    expect(intent.excludeIngredients.map(({ key }) => key)).toEqual(["sucre"]);
    expect(intent.vibes).toEqual([]);
    expect(intent.courses).toEqual([]);
  });
});

describe("compound catalog ingredients", () => {
  it.each([
    ["canned_tuna", { isVegetarian: false, isVegan: false }],
    ["soy_sauce", { isGlutenFree: false }],
    ["dark_chocolate", { isDairyFree: false, isVegan: false }],
    [
      "stock_cube",
      { isVegetarian: false, isVegan: false, isDairyFree: false, isGlutenFree: false },
    ],
  ] as const)("withholds unsupported diet flags for %s", (key, expected) => {
    expect(
      deriveRecipeSearchSignals({
        title: key,
        description: null,
        cookMin: 5,
        totalMin: 10,
        tags: [],
        ingredientCount: 1,
        directKeys: new Set([key]),
        expandedKeys: new Set([key]),
      }),
    ).toMatchObject(expected);
  });
});
