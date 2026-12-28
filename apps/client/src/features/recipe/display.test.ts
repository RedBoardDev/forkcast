import type { Line, RecipeView, Unit } from "@forkcast/core/contracts";
import {
  buildIngredientGroups,
  defaultServings,
  formatYieldLabel,
  maxServingsFor,
  sourceLine,
  stepTimers,
  timePills,
} from "./display";

const line = (key: string, overrides: Partial<Line> = {}): Line => ({
  key,
  rawText: key,
  nameText: key,
  note: null,
  quantityMin: null,
  quantityMax: null,
  unitId: null,
  unitRaw: null,
  packSize: null,
  packUnitId: null,
  qtyOrigin: "source",
  optional: false,
  ingredientId: null,
  matchStatus: "unmatched",
  matchConfidence: null,
  ...overrides,
});

const gram: Unit = {
  id: "g",
  dimension: "mass",
  toBase: 1,
  system: "metric",
  aliases: [
    { lang: "en", text: "g", isDisplay: true, isAbbrev: true },
    { lang: "fr", text: "g", isDisplay: true, isAbbrev: true },
  ],
};

const can: Unit = {
  id: "can",
  dimension: "count",
  toBase: 1,
  system: null,
  aliases: [
    { lang: "en", text: "can", isDisplay: true, isAbbrev: false },
    { lang: "fr", text: "boîtes", isDisplay: true, isAbbrev: false },
  ],
};

const pinch: Unit = {
  id: "pinch",
  dimension: "other",
  toBase: 1,
  system: null,
  aliases: [
    { lang: "en", text: "pinch", isDisplay: true, isAbbrev: false },
    { lang: "fr", text: "pincée", isDisplay: true, isAbbrev: false },
  ],
};

const tsp: Unit = {
  id: "tsp",
  dimension: "volume",
  toBase: 4.92892,
  system: "us",
  aliases: [
    { lang: "en", text: "tsp", isDisplay: true, isAbbrev: true },
    { lang: "fr", text: "c. à c.", isDisplay: true, isAbbrev: true },
  ],
};

const cup: Unit = {
  id: "cup",
  dimension: "volume",
  toBase: 236.588,
  system: "us",
  aliases: [
    { lang: "en", text: "cup", isDisplay: true, isAbbrev: false },
    { lang: "fr", text: "tasse", isDisplay: true, isAbbrev: false },
  ],
};

const units = new Map([
  ["g", gram],
  ["can", can],
  ["pinch", pinch],
  ["tsp", tsp],
  ["cup", cup],
]);

const recipe = (lines: Line[]): Pick<RecipeView, "groups" | "servings" | "language"> => ({
  servings: 4,
  language: "fr",
  groups: [{ key: "0193a000-0000-7000-8000-000000000001", title: null, lines }],
});

describe("buildIngredientGroups", () => {
  it("scales and rounds metric quantities", () => {
    const [group] = buildIngredientGroups(
      recipe([line("farine", { quantityMin: 250, unitId: "g" })]),
      6,
      units,
    );
    expect(group?.rows[0]?.quantity).toBe("375 g");
  });

  it("uses quarter glyphs and a French decimal for counts", () => {
    const rows = buildIngredientGroups(
      recipe([line("oeufs", { quantityMin: 3 }), line("citron", { quantityMin: 1 })]),
      2,
      units,
    )[0]?.rows;
    expect(rows?.map((r) => r.quantity)).toEqual(["1½", "½"]);
  });

  it("keeps a null quantity unscaled and marks estimated ones with ≈", () => {
    const rows = buildIngredientGroups(
      recipe([
        line("sel"),
        line("lait", { quantityMin: 20, unitId: "g", qtyOrigin: "estimated" }),
        line("sucre", { quantityMin: 10, quantityMax: 20, unitId: "g" }),
      ]),
      8,
      units,
    )[0]?.rows;
    expect(rows?.[0]).toMatchObject({ quantity: null, estimated: false });
    expect(rows?.[1]).toMatchObject({ quantity: "≈ 40 g", estimated: true });
    expect(rows?.[2]?.quantity).toBe("20–40 g");
  });

  it("does not scale a recipe with unknown servings", () => {
    const rows = buildIngredientGroups(
      { ...recipe([line("farine", { quantityMin: 200, unitId: "g" })]), servings: null },
      null,
      units,
    )[0]?.rows;
    expect(rows?.[0]?.quantity).toBe("200 g");
  });

  it("scales recipes with more than 12 servings accurately without clamping", () => {
    const base = defaultServings({ servings: 24 });
    expect(base).toBe(24);
    const rows = buildIngredientGroups(
      { ...recipe([line("farine", { quantityMin: 500, unitId: "g" })]), servings: 24 },
      48,
      units,
    )[0]?.rows;
    expect(rows?.[0]?.quantity).toBe("1000 g");
  });

  it("displays unitRaw when unitId is null", () => {
    const rows = buildIngredientGroups(
      recipe([line("lait", { quantityMin: 1, unitId: null, unitRaw: "verre" })]),
      4,
      units,
    )[0]?.rows;
    expect(rows?.[0]?.quantity).toBe("1 verre");
  });

  it("formats packSize and packUnitId while scaling only container count", () => {
    const rows = buildIngredientGroups(
      recipe([
        line("tomates pelées", {
          quantityMin: 2,
          unitId: "can",
          packSize: 400,
          packUnitId: "g",
        }),
        line("pois chiches", {
          quantityMin: 1,
          quantityMax: 2,
          unitId: null,
          unitRaw: "bocaux",
          packSize: 250,
          packUnitId: "g",
          qtyOrigin: "estimated",
        }),
      ]),
      8,
      units,
    )[0]?.rows;
    expect(rows?.[0]?.quantity).toBe("4 × 400 g boîtes");
    expect(rows?.[1]?.quantity).toBe("≈ 2–4 × 250 g bocaux");
  });

  it("displays qualitative units when quantityMin is null instead of dropping them (P0-16)", () => {
    const frRows = buildIngredientGroups(
      recipe([
        line("sel", { quantityMin: null, unitId: "pinch" }),
        line("huile d'olive", { quantityMin: null, unitId: null, unitRaw: "filet" }),
        line("poivre", { quantityMin: null, unitId: null, unitRaw: null }),
      ]),
      4,
      units,
    )[0]?.rows;
    expect(frRows?.map((r) => r.quantity)).toEqual(["pincée", "filet", null]);

    const enRows = buildIngredientGroups(
      { ...recipe([line("salt", { quantityMin: null, unitId: "pinch" })]), language: "en" },
      4,
      units,
    )[0]?.rows;
    expect(enRows?.[0]?.quantity).toBe("pinch");
  });

  it("preserves exact ⅛, ⅓, ⅔ fractions at 1x and respects language decimal separators (P0-16)", () => {
    const enRows = buildIngredientGroups(
      {
        ...recipe([
          line("salt", { quantityMin: 0.125, unitId: "tsp" }),
          line("milk", { quantityMin: 1 / 3, unitId: "cup" }),
          line("cream", { quantityMin: 2 / 3, unitId: "cup" }),
          line("sugar", { quantityMin: 1.5, unitId: "g" }),
        ]),
        language: "en",
      },
      4,
      units,
    )[0]?.rows;
    expect(enRows?.map((r) => r.quantity)).toEqual(["⅛ tsp", "⅓ cup", "⅔ cup", "1.5 g"]);

    const frRows = buildIngredientGroups(
      recipe([line("sucre", { quantityMin: 1.5, unitId: "g" })]),
      4,
      units,
    )[0]?.rows;
    expect(frRows?.[0]?.quantity).toBe("1,5 g");
  });
});

describe("recipe display helpers", () => {
  it("preserves unknown servings as null and allows high-yield servings without clamping to 12", () => {
    expect(defaultServings({ servings: null })).toBeNull();
    expect(defaultServings({ servings: 24 })).toBe(24);
    expect(defaultServings({ servings: 4 })).toBe(4);
    expect(maxServingsFor(4)).toBe(24);
    expect(maxServingsFor(24)).toBe(96);
  });

  it("normalizes yieldLabel cleanly", () => {
    expect(formatYieldLabel(" 45 cookies ")).toBe("45 cookies");
    expect(formatYieldLabel("   ")).toBeNull();
    expect(formatYieldLabel(null)).toBeNull();
    expect(formatYieldLabel(undefined)).toBeNull();
  });

  it("lists only known times and builds the source line", () => {
    expect(
      timePills({ prepMin: 15, cookMin: null, totalMin: 60 }).map((p) => `${p.kind}:${p.value}`),
    ).toEqual(["prep:15 min", "total:1 h"]);
    expect(sourceLine({ kind: "web", url: "https://www.marmiton.org/x", author: "Léa" })).toBe(
      "marmiton.org · par Léa",
    );
    expect(sourceLine({ kind: null, url: null, author: null })).toBeNull();
  });
});

it("keeps all inline cooking times while deduplicating the explicit timer", () => {
  expect(
    stepTimers({ text: "Cuire 10 min puis laisser reposer 5 min.", durationSec: 600 }).map(
      (t) => t.seconds,
    ),
  ).toEqual([600, 300]);
});
