import { describe, expect, it } from "vitest";
import type { Unit } from "../contracts/catalog";
import {
  buildShoppingList,
  type ShoppingConversion,
  type ShoppingLine,
  type ShoppingOffer,
} from "./shopping";

const unit = (id: string, dimension: Unit["dimension"], toBase = 1): Unit => ({
  id,
  dimension,
  toBase,
  system: null,
  aliases: [],
});

const units: readonly Unit[] = [
  unit("g", "mass"),
  unit("kg", "mass", 1000),
  unit("ml", "volume"),
  unit("dl", "volume", 100),
  unit("l", "volume", 1000),
  unit("rkl", "volume", 15),
  unit("cup", "volume", 236.588),
  unit("piece", "count"),
  unit("clove", "count"),
  unit("can", "count"),
  unit("pinch", "other"),
];

const line = (id: string, fields: Partial<ShoppingLine> = {}): ShoppingLine => ({
  id,
  ingredientId: null,
  name: id,
  unitId: null,
  unitRaw: null,
  quantityMin: null,
  quantityMax: null,
  packSize: null,
  packUnitId: null,
  estimated: false,
  ...fields,
});

const offer = (fields: Partial<ShoppingOffer> = {}): ShoppingOffer => ({
  productId: "product",
  priceCents: 600,
  size: 600,
  unit: "g",
  loose: false,
  ...fields,
});

const build = (
  lines: readonly ShoppingLine[],
  offers: Readonly<Record<string, ShoppingOffer>> = {},
  conversions: readonly ShoppingConversion[] = [],
) => buildShoppingList({ lines, units, conversions, offers: new Map(Object.entries(offers)) });

const grams = (id: string, ingredientId: string, quantityMin: number) =>
  line(id, { ingredientId, quantityMin, unitId: "g" });

describe("buildShoppingList grouping", () => {
  it("returns an empty list without lines", () => {
    expect(build([])).toEqual({ items: [], costCents: 0, purchaseCents: 0, unpricedCount: 0 });
  });

  it("shares one 600 g pack between two recipes using 300 g of chicken", () => {
    const list = build([grams("a", "chicken", 300), grams("b", "chicken", 300)], {
      chicken: offer({ priceCents: 599 }),
    });
    expect(list).toEqual({
      items: [
        {
          key: "ingredient:chicken:g",
          ingredientId: "chicken",
          name: "a",
          unit: "g",
          quantity: 600,
          lineIds: ["a", "b"],
          costCents: 599,
          purchaseCents: 599,
          packs: 1,
          surplus: 0,
          estimated: false,
          productId: "product",
        },
      ],
      costCents: 599,
      purchaseCents: 599,
      unpricedCount: 0,
    });
  });

  it("adds g to kg and dl to ml", () => {
    const list = build([
      grams("a", "flour", 250),
      line("b", { ingredientId: "flour", quantityMin: 1, unitId: "kg" }),
      line("c", { ingredientId: "milk", quantityMin: 2, unitId: "dl" }),
      line("d", { ingredientId: "milk", quantityMin: 50, unitId: "ml" }),
    ]);
    expect(list.items).toMatchObject([
      { key: "ingredient:flour:g", unit: "g", quantity: 1250 },
      { key: "ingredient:milk:ml", unit: "ml", quantity: 250 },
    ]);
  });

  it("keeps the recipe unit of an unpriced item when every line shares it", () => {
    const oil = { ingredientId: "oil", quantityMin: 1.5, unitId: "rkl" };
    expect(build([line("a", oil), line("b", oil)]).items).toMatchObject([
      { key: "ingredient:oil:ml", unit: "rkl", quantity: 3, costCents: null },
    ]);
  });

  it("never merges lines by name", () => {
    const tofu = { name: "tofu", quantityMin: 200, unitId: "g" };
    const list = build(
      [line("a", tofu), line("b", tofu), line("c", { ...tofu, ingredientId: "tofu" })],
      { "line:a": offer({ size: 200, priceCents: 250 }) },
    );
    expect(list.items).toMatchObject([
      { key: "line:a", purchaseCents: 250 },
      { key: "line:b", purchaseCents: null },
      { key: "ingredient:tofu:g", purchaseCents: null },
    ]);
  });

  it("adds a line that comes back when its recipe is planned twice", () => {
    const rice = line("a", { quantityMin: 100, unitId: "g" });
    expect(build([rice, rice]).items).toMatchObject([
      { key: "line:a", quantity: 200, lineIds: ["a"] },
    ]);
  });

  it("keeps lines without a quantity separate and unpriced", () => {
    const list = build(
      [
        line("a", { ingredientId: "salt" }),
        line("b", { ingredientId: "salt" }),
        grams("c", "salt", 10),
      ],
      { salt: offer() },
    );
    expect(list.items).toMatchObject([
      { key: "line:a", quantity: null, unit: null, costCents: null },
      { key: "line:b", quantity: null, unit: null, costCents: null },
      { key: "ingredient:salt:g", quantity: 10, costCents: 10 },
    ]);
    expect(list.unpricedCount).toBe(2);
  });

  it("does not add up units it does not know", () => {
    const punnet = { ingredientId: "berry", quantityMin: 2, unitRaw: "barquette" };
    const list = build([line("a", punnet), line("b", punnet)], {
      berry: offer({ unit: "piece", size: 1 }),
    });
    expect(list.items).toMatchObject([
      { key: "line:a", unit: "barquette", quantity: 2, costCents: null },
      { key: "line:b", unit: "barquette", quantity: 2, costCents: null },
    ]);
  });
});

describe("buildShoppingList quantities", () => {
  it("multiplies a pack size: 2 x 400 g", () => {
    const list = build(
      [
        line("a", {
          ingredientId: "tomato",
          quantityMin: 2,
          unitId: "can",
          packSize: 400,
          packUnitId: "g",
        }),
      ],
      { tomato: offer({ size: 400, priceCents: 89 }) },
      [{ ingredientId: "tomato", unitId: "can", gramsPerUnit: 240 }],
    );
    expect(list.items).toMatchObject([
      { quantity: 800, packs: 2, purchaseCents: 178, estimated: false },
    ]);
  });

  it("does not guess the size of a pack without a unit", () => {
    const list = build(
      [line("a", { ingredientId: "tomato", quantityMin: 2, unitId: "can", packSize: 400 })],
      { tomato: offer() },
      [{ ingredientId: "tomato", unitId: "can", gramsPerUnit: 240 }],
    );
    expect(list.items).toMatchObject([
      { key: "line:a", unit: "can", quantity: 2, costCents: null },
    ]);
  });

  it("buys the upper bound of a range and flags it", () => {
    const list = build([line("a", { ingredientId: "carrot", quantityMin: 2, quantityMax: 3 })], {
      carrot: offer({ unit: "piece", size: 1, priceCents: 20 }),
    });
    expect(list.items).toMatchObject([{ quantity: 3, purchaseCents: 60, estimated: true }]);
  });

  it("does not flag a range with equal bounds", () => {
    const list = build([line("a", { quantityMin: 2, quantityMax: 2 })]);
    expect(list.items).toMatchObject([{ quantity: 2, unit: "piece", estimated: false }]);
  });

  it("keeps the estimated flag of any merged line", () => {
    const list = build([grams("a", "rice", 100), { ...grams("b", "rice", 100), estimated: true }]);
    expect(list.items).toMatchObject([{ quantity: 200, estimated: true }]);
  });
});

describe("buildShoppingList conversions", () => {
  it("uses the conversions of the ingredient and flags the result", () => {
    const list = build(
      [line("a", { ingredientId: "onion", quantityMin: 2 }), grams("b", "onion", 100)],
      { onion: offer({ size: 1000, priceCents: 150, loose: true }) },
      [
        { ingredientId: "onion", unitId: "piece", gramsPerUnit: 150 },
        { ingredientId: "carrot", unitId: "piece", gramsPerUnit: 80 },
      ],
    );
    expect(list.items).toMatchObject([
      { key: "ingredient:onion:g", quantity: 400, costCents: 60, estimated: true },
    ]);
  });

  it("derives a density from another volume unit", () => {
    const list = build(
      [line("a", { ingredientId: "flour", quantityMin: 2.36588, unitId: "dl" })],
      { flour: offer({ size: 1000, priceCents: 100 }) },
      [
        { ingredientId: "flour", unitId: "rkl", gramsPerUnit: 8 },
        { ingredientId: "flour", unitId: "cup", gramsPerUnit: 125 },
      ],
    );
    expect(list.items).toMatchObject([{ unit: "g", quantity: 125, estimated: true }]);
  });

  it("converts grams to an offer in ml or pieces", () => {
    const list = build(
      [grams("a", "milk", 515), grams("b", "onion", 300)],
      {
        milk: offer({ unit: "ml", size: 1000, priceCents: 100 }),
        onion: offer({ unit: "piece", size: 1, priceCents: 30 }),
      },
      [
        { ingredientId: "milk", unitId: "ml", gramsPerUnit: 1.03 },
        { ingredientId: "onion", unitId: "piece", gramsPerUnit: 150 },
      ],
    );
    expect(list.items).toMatchObject([
      { unit: "ml", quantity: 500, costCents: 50, packs: 1 },
      { unit: "piece", quantity: 2, purchaseCents: 60 },
    ]);
  });

  it("leaves incompatible units apart and unpriced", () => {
    const list = build(
      [
        grams("a", "garlic", 50),
        line("b", { ingredientId: "garlic", quantityMin: 2, unitId: "clove" }),
        line("c", { ingredientId: "garlic", quantityMin: 1, unitId: "dl" }),
      ],
      { garlic: offer({ size: 100, priceCents: 100 }) },
      [{ ingredientId: "garlic", unitId: "clove", gramsPerUnit: Number.NaN }],
    );
    expect(list.items).toMatchObject([
      { key: "ingredient:garlic:g", quantity: 50, costCents: 50 },
      { key: "ingredient:garlic:clove", quantity: 2, unit: "clove", productId: null },
      { key: "ingredient:garlic:ml", quantity: 1, unit: "dl", productId: null },
    ]);
    expect(list).toMatchObject({ costCents: 50, purchaseCents: 100, unpricedCount: 2 });
  });
});

describe("buildShoppingList prices", () => {
  it("rounds up to whole packs and reports the surplus", () => {
    const list = build([grams("a", "chicken", 700)], { chicken: offer() });
    expect(list.items).toMatchObject([
      { costCents: 700, purchaseCents: 1200, packs: 2, surplus: 500 },
    ]);
  });

  it("buys pieces by the pack", () => {
    const list = build([line("a", { ingredientId: "egg", quantityMin: 3 })], {
      egg: offer({ unit: "piece", size: 10, priceCents: 259 }),
    });
    expect(list.items).toMatchObject([
      { unit: "piece", quantity: 3, costCents: 78, purchaseCents: 259, packs: 1, surplus: 7 },
    ]);
  });

  it("prorates a loose product", () => {
    const list = build([grams("a", "carrot", 350)], {
      carrot: offer({ size: 1000, priceCents: 129, loose: true }),
    });
    expect(list.items).toMatchObject([
      { costCents: 45, purchaseCents: 45, packs: null, surplus: 0 },
    ]);
  });

  it("charges at least one cent for a tiny amount", () => {
    const list = build([grams("a", "salt", 1)], { salt: offer({ size: 1000, priceCents: 60 }) });
    expect(list.items).toMatchObject([{ costCents: 1, purchaseCents: 60, surplus: 999 }]);
  });

  it("does not buy an extra pack because of floating noise", () => {
    const list = build([grams("a", "yeast", 0.1), grams("b", "yeast", 0.2)], {
      yeast: offer({ size: 0.3, priceCents: 10 }),
    });
    expect(list.items).toMatchObject([{ quantity: 0.3, packs: 1, surplus: 0 }]);
  });

  it("ignores an invalid offer", () => {
    const invalid = [
      { priceCents: 0 },
      { priceCents: -5 },
      { priceCents: 1.5 },
      { priceCents: Number.NaN },
      { size: 0 },
      { size: Number.POSITIVE_INFINITY },
    ];
    for (const fields of invalid) {
      const list = build([line("a", { ingredientId: "rice", quantityMin: 1, unitId: "kg" })], {
        rice: offer(fields),
      });
      expect(list).toMatchObject({
        items: [{ unit: "kg", quantity: 1, costCents: null, productId: null }],
        purchaseCents: 0,
        unpricedCount: 1,
      });
    }
  });

  it("totals only the priced items", () => {
    const list = build(
      [grams("a", "chicken", 300), grams("b", "rice", 200), grams("c", "beef", 400)],
      { chicken: offer(), beef: offer({ size: 400, priceCents: 450 }) },
    );
    expect(list).toMatchObject({ costCents: 750, purchaseCents: 1050, unpricedCount: 1 });
  });
});
