import { describe, expect, it } from "vitest";
import { buildShoppingList, type ShoppingOffer } from "./shopping";

const fruit = {
  productId: "lemon",
  priceCents: 289,
  unit: "g",
  size: 1000,
  loose: true,
  approximate: true,
  gramsPerPiece: 215,
} as const;
const quote = (amounts: number[], offer: ShoppingOffer = fruit, unitId: string | null = null) =>
  buildShoppingList({
    units: [],
    conversions: [],
    offers: new Map([["lemon", offer]]),
    lines: amounts.map((quantityMin, i) => ({
      id: String(i),
      name: "lemon",
      ingredientId: "lemon",
      quantityMin,
      quantityMax: null,
      unitId,
      unitRaw: null,
      packSize: null,
      packUnitId: null,
      estimated: false,
    })),
  }).items[0];

describe("piece purchases with a weight-based shelf price", () => {
  it("buys a whole fruit for half a lemon and retains the other half", () => {
    expect(quote([0.5])).toMatchObject({
      quantity: 107.5,
      unit: "g",
      costCents: 31,
      purchaseCents: 62,
      packs: 1,
      surplus: 107.5,
      estimated: true,
    });
  });
  it("rounds only after merging recipes and respects gram inputs", () => {
    expect(quote([0.5, 0.5])).toMatchObject({
      costCents: 62,
      purchaseCents: 62,
      packs: 1,
      surplus: 0,
    });
    expect(quote([216], fruit, "g")).toMatchObject({
      costCents: 62,
      purchaseCents: 124,
      packs: 2,
      surplus: 214,
    });
  });
  it("keeps divisible loose goods and prepacked produce separate", () => {
    expect(quote([125], { ...fruit, gramsPerPiece: null }, "g")).toMatchObject({
      packs: null,
      purchaseCents: 36,
      surplus: 0,
    });
    expect(quote([1], { ...fruit, loose: false, size: 645 })).toMatchObject({
      packs: 1,
      purchaseCents: 289,
      surplus: 430,
    });
  });
});
