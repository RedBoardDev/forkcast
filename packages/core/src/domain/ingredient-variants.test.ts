import { expect, it } from "vitest";
import { refineIngredientId } from "./ingredient-names";
import { createPantryMatcher } from "./pantry";
import { buildCatalogIndex } from "./search";

const row = (id: string, parentId: string | null, name: string) => ({
  id,
  key: id,
  parentId,
  categoryKey: "dairy",
  idf: 1,
  aliases: [{ lang: "fr", name, nameNorm: name, isPrimary: true }],
});
const parent = row("milk", null, "lait");
const variant = row("whole", "milk", "lait entier");
const catalog = buildCatalogIndex([parent, variant], "fr");
const line = {
  id: "line",
  name: "lait entier",
  ingredientId: "milk",
  matchStatus: "matched",
  quantityMin: 250,
  quantityMax: null,
  unitId: "ml",
  unitRaw: null,
  packSize: null,
  packUnitId: null,
  estimated: false,
  optional: false,
};
it("does not count the generic parent as sufficient for a variant from an old recipe", () => {
  const match = createPantryMatcher(
    {
      items: [{ name: "lait", quantity: 500, unit: "ml", priority: false }],
      includeOptional: false,
      servings: null,
    },
    catalog,
    [],
    [],
  );
  expect(match({ servings: 1, lines: [line] })).toMatchObject([
    { name: "lait entier", status: "check" },
  ]);
  expect(match({ servings: 1, lines: [{ ...line, matchStatus: "manual" }] })).toMatchObject([
    { status: "enough" },
  ]);
});
it("never guesses between siblings or refines restricted lines", () => {
  expect(refineIngredientId(line, line.name, () => ["whole", "other"], catalog.byId)).toBe("milk");
  expect(
    refineIngredientId(
      { ...line, note: "ou lait écrémé" },
      line.name,
      () => ["whole"],
      catalog.byId,
    ),
  ).toBe("milk");
});

it("keeps a removed link separate from confirmed demand for the same food", () => {
  const match = createPantryMatcher(
    {
      items: [{ name: "lait entier", quantity: 300, unit: "ml", priority: true }],
      includeOptional: false,
      servings: null,
    },
    catalog,
    [],
    [],
  );
  const needs = match({
    servings: 1,
    lines: [line, { ...line, id: "removed", ingredientId: null, matchStatus: "manual" }],
  });
  expect(needs).toMatchObject([
    { name: "lait entier", status: "enough", priority: true },
    { name: "lait entier", status: "check", priority: false, shortfall: null },
  ]);
});
