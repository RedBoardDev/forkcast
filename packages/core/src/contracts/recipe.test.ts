import { describe, expect, it } from "vitest";
import {
  captureMetaSchema,
  createRecipe,
  deleteRecipe,
  httpUrlSchema,
  lineInputSchema,
  matchIngredients,
  matchIngredientsRequestSchema,
  parsedIngredientMatchSchema,
  recipePatchSchema,
  recipeWriteSchema,
  stepInputSchema,
  updateRecipe,
} from "./index";

const line = {
  rawText: "2 à 3 tomates",
  nameText: "tomates",
  note: null,
  quantityMin: 2,
  quantityMax: 3,
  unitId: null,
  qtyOrigin: "source",
  optional: false,
  ingredientId: null,
  matchStatus: "unmatched",
  matchConfidence: null,
};

describe("recipe contracts", () => {
  it("uses the same ingredient field limits for matching and saving", () => {
    const rawText = "x".repeat(500);
    expect(matchIngredientsRequestSchema.safeParse({ lines: [rawText] }).success).toBe(true);
    expect(matchIngredientsRequestSchema.safeParse({ lines: [`${rawText}x`] }).success).toBe(false);
    const match = {
      ...lineInputSchema.parse(line),
      candidates: [],
      bestMatchId: null,
    };
    for (const [field, length] of [
      ["rawText", 500],
      ["nameText", 200],
      ["note", 500],
      ["unitRaw", 100],
    ] as const) {
      const full = { ...match, [field]: "x".repeat(length) };
      const overflow = { ...match, [field]: "x".repeat(length + 1) };
      for (const schema of [lineInputSchema, parsedIngredientMatchSchema]) {
        expect(schema.safeParse(full).success).toBe(true);
        expect(schema.safeParse(overflow).success).toBe(false);
      }
    }
  });

  it("accepts a range, a null quantity, optional logical key, and defaults new fields to null", () => {
    const parsed = lineInputSchema.parse(line);
    expect(parsed.unitRaw).toBeNull();
    expect(parsed.packSize).toBeNull();
    expect(parsed.packUnitId).toBeNull();

    const withPack = lineInputSchema.parse({
      ...line,
      key: "0193a000-0000-7000-8000-000000000001",
      unitId: "can",
      packSize: 400,
      packUnitId: "g",
    });
    expect(withPack.packSize).toBe(400);
    expect(withPack.packUnitId).toBe("g");

    const toTaste = { ...line, quantityMin: null, quantityMax: null, qtyOrigin: "unspecified" };
    expect(lineInputSchema.safeParse(toTaste).success).toBe(true);
  });

  it("rejects quantityMax below quantityMin or without quantityMin", () => {
    expect(lineInputSchema.safeParse({ ...line, quantityMax: 1 }).success).toBe(false);
    expect(lineInputSchema.safeParse({ ...line, quantityMin: null }).success).toBe(false);
  });

  it("rejects packUnitId without packSize and non-positive packSize", () => {
    expect(lineInputSchema.safeParse({ ...line, packUnitId: "g" }).success).toBe(false);
    expect(lineInputSchema.safeParse({ ...line, packSize: 0, packUnitId: "g" }).success).toBe(
      false,
    );
  });

  it("defaults step sectionTitle to null and accepts optional UUID key", () => {
    const parsed = stepInputSchema.parse({ text: "Faire revenir.", durationSec: null });
    expect(parsed.sectionTitle).toBeNull();
    expect(parsed.key).toBeUndefined();
  });

  it("keeps recipe numbers within their storage precision", () => {
    for (const invalid of [0.00001, 100_000_000]) {
      for (const field of ["quantityMin", "quantityMax", "packSize"]) {
        expect(
          lineInputSchema.safeParse({ ...line, quantityMax: null, [field]: invalid }).success,
        ).toBe(false);
      }
    }
    for (const valid of [0.0001, 1 / 3, 99_999_999.9999]) {
      expect(
        lineInputSchema.safeParse({ ...line, quantityMax: null, quantityMin: valid }).success,
      ).toBe(true);
    }
    const overflow = 2 ** 31;
    expect(recipeWriteSchema.shape.servings.safeParse(overflow).success).toBe(false);
    expect(recipeWriteSchema.shape.times.shape.totalMin.safeParse(overflow).success).toBe(false);
    expect(stepInputSchema.shape.durationSec.safeParse(overflow).success).toBe(false);
  });

  it("requires a version on PATCH", () => {
    const shape = recipePatchSchema.shape;
    expect(shape.version.safeParse(undefined).success).toBe(false);
  });

  it("declares auth and status on the recipe and match routes", () => {
    for (const route of [createRecipe, updateRecipe, deleteRecipe, matchIngredients]) {
      expect(route.auth).toBe("any");
    }
    expect(Object.keys(createRecipe.responses)).toContain("201");
    expect(Object.keys(deleteRecipe.responses)).toContain("204");
  });

  it("enforces credential-free http(s) URLs on recipe and capture contracts and accepts optional tagIds/collectionIds", () => {
    expect(httpUrlSchema.safeParse("https://example.com/recipe").success).toBe(true);
    expect(httpUrlSchema.safeParse("javascript:alert(1)").success).toBe(false);
    expect(httpUrlSchema.safeParse("file:///etc/passwd").success).toBe(false);
    expect(httpUrlSchema.safeParse("https://user:pass@example.com/recipe").success).toBe(false);

    expect(
      captureMetaSchema.safeParse({
        v: 1,
        inputKind: "url",
        url: "javascript:alert(1)",
      }).success,
    ).toBe(false);

    expect(
      recipeWriteSchema.shape.tagIds.safeParse(["0193a000-0000-7000-8000-000000000001"]).success,
    ).toBe(true);
    expect(
      recipeWriteSchema.shape.collectionIds.safeParse(["0193a000-0000-7000-8000-000000000002"])
        .success,
    ).toBe(true);
  });
});
