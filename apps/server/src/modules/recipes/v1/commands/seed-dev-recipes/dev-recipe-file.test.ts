import { describe, expect, it } from "vitest";
import { readCatalogSeed } from "../../../../catalog/exposed";
import { assertDevDatabase } from "./command";
import { readDevRecipes, toRecipeWrite } from "./dev-recipe-file";

describe("dev recipe file", () => {
  const records = readDevRecipes();
  const catalog = readCatalogSeed();

  it("holds about ten recipes with unique keys that map to valid RecipeWrite bodies", () => {
    expect(records.length).toBeGreaterThanOrEqual(10);
    expect(new Set(records.map((record) => record.key)).size).toBe(records.length);
    for (const record of records) expect(() => toRecipeWrite(record)).not.toThrow();
  });

  it("only names units and ingredients that the catalog seed has", () => {
    const unitIds = new Set(catalog.units.map((unit) => unit.id));
    const ingredientKeys = new Set(catalog.ingredients.map((ingredient) => ingredient.key));
    for (const record of records) {
      for (const line of record.groups.flatMap((group) => group.lines)) {
        if (line.unitId !== null) expect(unitIds, line.rawText).toContain(line.unitId);
        if (line.ingredientKey !== undefined) {
          expect(ingredientKeys, line.rawText).toContain(line.ingredientKey);
        }
      }
    }
  });

  it("covers the format: groups, ranges, to taste, estimates, optional lines, step durations", () => {
    const writes = records.map(toRecipeWrite);
    const lines = writes.flatMap((recipe) => recipe.groups.flatMap((group) => group.lines));
    expect(writes.some((recipe) => recipe.groups.length > 1)).toBe(true);
    expect(lines.some((line) => line.quantityMax !== null)).toBe(true);
    expect(lines.some((line) => line.quantityMin === null)).toBe(true);
    expect(lines.some((line) => line.qtyOrigin === "estimated")).toBe(true);
    expect(lines.some((line) => line.optional)).toBe(true);
    expect(writes.some((recipe) => recipe.servings === null)).toBe(true);
    expect(writes.flatMap((recipe) => recipe.steps).some((step) => step.durationSec !== null)).toBe(
      true,
    );
  });
});

describe("assertDevDatabase", () => {
  it("allows *_dev and *_test databases anywhere, and forkcast on localhost", () => {
    expect(() => assertDevDatabase("postgresql://u:p@db.internal:5432/forkcast_dev")).not.toThrow();
    expect(() =>
      assertDevDatabase("postgresql://u:p@db.internal:5432/forkcast_test"),
    ).not.toThrow();
    expect(() => assertDevDatabase("postgresql://u:p@localhost:5432/forkcast")).not.toThrow();
    expect(() => assertDevDatabase("postgresql://u:p@127.0.0.1:5432/forkcast")).not.toThrow();
  });

  it("refuses any other database", () => {
    expect(() => assertDevDatabase("postgresql://u:p@db:5432/forkcast")).toThrow(/Refusing/);
    expect(() => assertDevDatabase("postgresql://u:p@localhost:5432/recipes")).toThrow(/Refusing/);
    expect(() => assertDevDatabase("postgresql://u:p@localhost:5432/forkcast_dev_old")).toThrow(
      /Refusing/,
    );
  });
});
