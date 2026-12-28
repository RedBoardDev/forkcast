import { describe, expect, it } from "vitest";
import { fridgeScanSchema, type Pantry, pantrySchema, type Unit } from "../contracts";
import { createPantryMatcher, pantryScore } from "./pantry";
import { buildCatalogIndex } from "./search";
import type { ShoppingLine } from "./shopping";

const ingredient = (id: string, names: string[], parentId: string | null = null) => ({
  id,
  key: id,
  parentId,
  idf: 1,
  categoryKey: "food",
  aliases: names.map((name, i) => ({
    name,
    nameNorm: name,
    lang: i ? "en" : "fr",
    isPrimary: true,
  })),
});
const catalog = buildCatalogIndex(
  [
    ingredient("egg", ["œuf", "egg"]),
    ingredient("milk", ["lait", "milk"]),
    ingredient("chicken", ["poulet", "chicken"]),
    ingredient("breast", ["blanc de poulet"], "chicken"),
    ingredient("coconut", ["lait de coco"]),
  ],
  "fr",
);
const unit = (id: string, dimension: Unit["dimension"], toBase = 1): Unit => ({
  id,
  dimension,
  toBase,
  aliases: [],
  system: null,
});
const units = [
  unit("g", "mass"),
  unit("kg", "mass", 1000),
  unit("piece", "count"),
  unit("ml", "volume"),
  unit("dl", "volume", 100),
];
const line = (
  name: string,
  quantityMin: number | null,
  unitId: string | null = null,
  patch: Partial<ShoppingLine & { optional: boolean }> = {},
) => ({
  name,
  id: name,
  ingredientId: null,
  quantityMin,
  quantityMax: null,
  unitId,
  packSize: null,
  packUnitId: null,
  unitRaw: null,
  estimated: false,
  optional: false,
  ...patch,
});
const stock: Pantry = {
  items: [
    { name: "ŒUF", quantity: 2, unit: "piece", priority: false },
    { name: "egg", quantity: 1, unit: "piece", priority: true },
    { name: "lait", quantity: 500, unit: "ml", priority: false },
    { name: "chicken", quantity: 300, unit: "g", priority: false },
  ],
  servings: null,
  includeOptional: false,
};
const match = (patch: Partial<Pantry> = {}) =>
  createPantryMatcher({ ...stock, ...patch }, catalog, units, [
    { ingredientId: "egg", unitId: "piece", gramsPerUnit: 50 },
  ]);

describe("pantry matching", () => {
  it("adds repeated lines and stock across languages before scaling the upper end of a range", () => {
    const lines = [line("egg", 1), line("œuf", 1, null, { quantityMax: 2 })];
    expect(match()({ servings: 2, lines })).toEqual([
      { name: "œuf", status: "enough", priority: true, shortfall: null },
    ]);
    expect(match({ servings: 4 })({ servings: 2, lines })).toMatchObject([
      { status: "short", shortfall: { quantity: 3, unit: "piece" } },
    ]);
  });
  it("honors package sizes, dimensions and explicit piece weights only", () => {
    const lines = [
      line("œuf", 200, "g"),
      line("lait", 4, "dl"),
      line("poulet", 2, null, { packSize: 0.2, packUnitId: "kg" }),
    ];
    expect(match()({ servings: 2, lines })).toMatchObject([
      { status: "short", shortfall: { quantity: 50, unit: "g" } },
      { status: "enough" },
      { status: "short", shortfall: { quantity: 100, unit: "g" } },
    ]);
    expect(match()({ servings: 2, lines: [line("milk", 50, "g")] })).toMatchObject([
      { status: "check" },
    ]);
  });
  it("requires review for a relative and never spends the same parent twice", () => {
    const breast = line("fillet", 100, "g", { ingredientId: "breast" });
    expect(match()({ servings: 1, lines: [breast] })).toMatchObject([
      { name: "blanc de poulet", status: "check", shortfall: null },
    ]);
    expect(match()({ servings: 1, lines: [breast, line("poulet", 200, "g")] })).toMatchObject([
      { status: "missing", shortfall: { quantity: 100, unit: "g" } },
      { status: "enough" },
    ]);
  });
  it("distinguishes similar foods, skips optional lines and reports scaled missing quantities", () => {
    const lines = [line("lait de coco", 2, "dl"), line("egg", 1, null, { optional: true })];
    const needs = match({ servings: 3 })({ servings: 2, lines });
    expect(needs).toMatchObject([{ status: "missing", shortfall: { quantity: 300, unit: "ml" } }]);
    expect(pantryScore(needs)).toBeNull();
    expect(match({ includeOptional: true })({ servings: 2, lines })).toHaveLength(2);
  });
  it("does not claim enough for unknown or incomparable quantities and unknown portions", () => {
    const lines = [
      line("chicken", null),
      line("milk", 2, null, { unitRaw: "splash" }),
      line("egg", 2),
    ];
    expect(match()({ servings: 2, lines }).map((n) => n.status)).toEqual([
      "check",
      "check",
      "enough",
    ]);
    const unknown = match({ servings: 2 })({
      servings: null,
      lines: [line("egg", 2), line("sel", 1, "g")],
    });
    expect(unknown).toMatchObject([
      { status: "check", shortfall: null },
      { status: "missing", shortfall: null },
    ]);
  });
  it("keeps literal food names usable without a catalog match", () => {
    const items: Pantry["items"] = [
      { name: "Pâte d’azuki", quantity: null, unit: null, priority: false },
    ];
    expect(match({ items })({ servings: 2, lines: [line("pate d'azuki", 50, "g")] })).toMatchObject(
      [{ status: "check" }],
    );
  });
  it("limits the ready-only view to complete recipes even when a missing amount has priority", () => {
    const score = (...lines: ReturnType<typeof line>[]) =>
      pantryScore(match()({ servings: 2, lines }), true);
    expect(score(line("egg", 3))).not.toBeNull();
    expect(score(line("egg", 4))).toBeNull();
    expect(score(line("egg", 2), line("lait", null))).toBeNull();
    expect(score(line("egg", 2), line("miso", 10, "g"))).toBeNull();
    expect(score()).toBeNull();
  });
  it("prioritizes use-up items among feasible recipes and drops zero overlap", () => {
    const score = (...lines: ReturnType<typeof line>[]) =>
      pantryScore(match()({ servings: 1, lines }));
    expect(score(line("egg", 2))).toBeGreaterThan(score(line("lait", 200, "ml")) ?? Infinity);
    expect(score(line("lait", 200, "ml"))).toBeGreaterThan(
      score(line("egg", 4), line("sel", 1, "g")) ?? Infinity,
    );
    expect(score()).toBeNull();
    expect(score(line("miso", 20, "g"))).toBeNull();
  });
  it("rejects mismatched quantities, unbounded scans and an empty pantry", () => {
    const food = { name: "egg", quantity: 1, unit: null, confidence: "clear" };
    expect(fridgeScanSchema.safeParse({ items: [food] }).success).toBe(false);
    expect(
      fridgeScanSchema.safeParse({ items: Array(41).fill({ ...food, unit: "piece" }) }).success,
    ).toBe(false);
    expect(fridgeScanSchema.safeParse({ items: [] }).success).toBe(true);
    expect(pantrySchema.safeParse({ ...stock, items: [] }).success).toBe(false);
    expect(pantrySchema.safeParse({ ...stock, servings: 0 }).success).toBe(false);
  });
});

it("keeps alternatives, explicit removals and ambiguous imports out of the ready list", () => {
  for (const flags of [
    { note: "or oat milk" },
    { matchStatus: "ambiguous" },
    { matchStatus: "manual" },
  ]) {
    expect(
      match()({ servings: 1, lines: [{ ...line("milk", 150, "ml"), ...flags }] }),
    ).toMatchObject([{ status: "check" }]);
  }
  expect(
    match()({
      servings: 1,
      lines: [line("2% milk", 150, "ml", { ingredientId: "milk" }), line("large egg", 1)],
    }),
  ).toMatchObject([{ status: "enough" }, { status: "enough" }]);
});
