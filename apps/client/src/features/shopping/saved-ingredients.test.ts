import type { Line, ShoppingIngredient } from "@forkcast/core/contracts";
import { lookupLine, recipeSource } from "./basket";

const base: Line = {
  nameText: "lait entier",
  rawText: "1 l de lait entier",
  key: "milk",
  ingredientId: "generic",
  matchStatus: "matched",
  matchConfidence: 1,
  note: null,
  quantityMin: 1,
  quantityMax: null,
  unitId: "l",
  unitRaw: null,
  packUnitId: null,
  packSize: null,
  optional: false,
  qtyOrigin: "source",
};
const whole: ShoppingIngredient = {
  label: "lait entier",
  id: "whole",
  finnishName: "täysmaito",
  conversions: [],
  aisleOrder: null,
  categoryKey: "dairy",
};
const make = (line: Line, metadata: (ShoppingIngredient | null)[]) =>
  recipeSource(
    {
      id: "old",
      servings: 2,
      title: "Gratin",
      groups: [{ title: null, key: "base", lines: [line] }],
    },
    2,
    metadata,
  ).lines[0];
it("requests a current identity for automatic links and keeps user overrides", () => {
  expect(lookupLine(base)).toMatchObject({
    name: "lait entier",
    ingredientId: "generic",
    matchStatus: "matched",
  });
  expect(make(base, [whole])?.ingredientId).toBe("whole");
  const manual = { ...base, matchStatus: "manual" as const };
  expect(lookupLine(manual).name).toBe("");
  expect(make(manual, [whole])).toMatchObject({ ingredientId: "generic", ingredient: null });
  expect(make({ ...manual, ingredientId: null }, [whole])?.ingredientId).toBeNull();
});
it("does not price a stale association while lookup is missing or the note is restrictive", () => {
  expect(make(base, [])?.ingredientId).toBeNull();
  const restricted = { ...base, note: "ou du lait végétal" };
  expect(lookupLine(restricted)).toMatchObject({ name: "", ingredientId: null });
  expect(make(restricted, [whole])?.ingredientId).toBeNull();
});
