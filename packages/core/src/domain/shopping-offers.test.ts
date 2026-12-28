import { describe, expect, it } from "vitest";
import { parseIngredientLine } from "./ingredient-parser";
import { buildShoppingList, type ShoppingOffer } from "./shopping";

const quote = (raw: string, offer: ShoppingOffer) =>
  buildShoppingList({
    lines: [
      {
        ...parseIngredientLine(raw),
        id: "i",
        ingredientId: "food",
        name: "food",
        estimated: false,
      },
    ],
    units: [{ id: "ml", dimension: "volume", toBase: 1, aliases: [], system: null }],
    conversions: [{ ingredientId: "food", unitId: "piece", gramsPerUnit: 120 }],
    offers: new Map([["food", offer]]),
  });
describe("store pricing", () => {
  const bottle = {
    productId: "bottle",
    priceCents: 124,
    depositCents: 15,
    size: 250,
    unit: "ml",
    loose: false,
  } as const;
  it("charges a deposit on each purchased bottle only", () => {
    expect(quote("300ml drink", bottle)).toMatchObject({
      costCents: 149,
      purchaseCents: 278,
      items: [{ packs: 2, surplus: 200 }],
    });
  });
  it("uses the chosen product's piece weight in preference to a generic estimate", () => {
    expect(
      quote("2 lemons", {
        productId: "lemon",
        priceCents: 289,
        size: 1000,
        unit: "g",
        loose: true,
        approximate: true,
        gramsPerPiece: 215,
      }),
    ).toMatchObject({
      costCents: 124,
      purchaseCents: 124,
      items: [{ quantity: 430, estimated: true }],
    });
  });
  it("flags an approximate price even when no conversion is needed", () => {
    expect(quote("200 ml milk", { ...bottle, approximate: true }).items[0]?.estimated).toBe(true);
  });
  it("does not prorate a deposit", () => {
    expect(quote("100ml juice", { ...bottle, loose: true }).unpricedCount).toBe(1);
  });
});

it("applies a personal density across compatible volume units before rounding to packs", () => {
  const units = ["dl", "ml"].map((id) => ({
    id,
    dimension: "volume" as const,
    toBase: id === "dl" ? 100 : 1,
    aliases: [],
    system: null,
  }));
  const lines = ["1 dl sugar", "50 ml sugar", "1 bag sugar"].map((raw, i) => ({
    ...parseIngredientLine(raw),
    id: String(i),
    name: "Sugar",
    ingredientId: "food",
    estimated: false,
  }));
  const result = buildShoppingList({
    lines,
    units,
    conversions: [],
    offers: new Map([
      [
        "food",
        {
          productId: "sku",
          priceCents: 200,
          size: 200,
          unit: "g",
          loose: false,
          perUnit: { unitId: "dl", amount: 80 },
        },
      ],
    ]),
  });
  expect(result).toMatchObject({
    unpricedCount: 1,
    costCents: 120,
    purchaseCents: 200,
    items: [{ quantity: 120, unit: "g", estimated: true, surplus: 80 }, { costCents: null }],
  });
});
