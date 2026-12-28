import { describe, expect, it } from "vitest";
import { formatQuantity, roundForDisplay, scaleLine, servingsFactor } from "./scaling";

const gram = { dimension: "mass", system: "metric", toBase: 1 } as const;
const kilogram = { dimension: "mass", system: "metric", toBase: 1000 } as const;
const millilitre = { dimension: "volume", system: "metric", toBase: 1 } as const;
const tablespoon = { dimension: "volume", system: "us", toBase: 15 } as const;
const piece = { dimension: "count", system: null, toBase: 1 } as const;

describe("scaleLine", () => {
  it("multiplies both ends of a range", () => {
    const line = { nameText: "tomates", quantityMin: 2, quantityMax: 3 };
    expect(scaleLine(line, 1.5)).toEqual({ nameText: "tomates", quantityMin: 3, quantityMax: 4.5 });
  });

  it("keeps a single quantity single", () => {
    expect(scaleLine({ quantityMin: 200, quantityMax: null }, 2)).toEqual({
      quantityMin: 400,
      quantityMax: null,
    });
  });

  it("keeps a null quantity (to taste) null", () => {
    expect(scaleLine({ quantityMin: null, quantityMax: null }, 3)).toEqual({
      quantityMin: null,
      quantityMax: null,
    });
  });

  it("rejects a zero, negative or infinite factor", () => {
    const line = { quantityMin: 1, quantityMax: null };
    expect(() => scaleLine(line, 0)).toThrow(RangeError);
    expect(() => scaleLine(line, -1)).toThrow(RangeError);
    expect(() => scaleLine(line, Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});

describe("servingsFactor", () => {
  it("divides the wanted servings by the recipe servings", () => {
    expect(servingsFactor(4, 6)).toBe(1.5);
  });

  it("does not scale a recipe with unknown servings", () => {
    expect(servingsFactor(null, 6)).toBe(1);
  });

  it("rejects zero wanted servings", () => {
    expect(() => servingsFactor(4, 0)).toThrow(RangeError);
  });
});

describe("roundForDisplay", () => {
  it("rounds grams by magnitude", () => {
    expect(roundForDisplay(0.33, gram)).toBe(0.35);
    expect(roundForDisplay(2.3, gram)).toBe(2.5);
    expect(roundForDisplay(33.3, gram)).toBe(33);
    expect(roundForDisplay(333.3, gram)).toBe(335);
    expect(roundForDisplay(1234, gram)).toBe(1230);
  });

  it("rounds a large metric unit on its base value", () => {
    expect(roundForDisplay(1.237, kilogram)).toBe(1.24);
    expect(roundForDisplay(0.1666, kilogram)).toBe(0.165);
  });

  it("rounds millilitres like grams", () => {
    expect(roundForDisplay(187.5, millilitre)).toBe(190);
  });

  it("never rounds a small metric amount to zero", () => {
    expect(roundForDisplay(0.01, gram)).toBe(0.01);
  });

  it("rounds counts and spoons to quarters", () => {
    expect(roundForDisplay(1.3, piece)).toBe(1.25);
    expect(roundForDisplay(2.6, piece)).toBe(2.5);
    expect(roundForDisplay(0.7, tablespoon)).toBe(0.75);
    expect(roundForDisplay(0.7, { dimension: "volume", system: "metric", toBase: 15 })).toBe(0.75);
    expect(roundForDisplay(1.5, { dimension: "volume", system: "metric", toBase: 15 })).toBe(1.5);
    expect(roundForDisplay(1.9, null)).toBe(2);
  });

  it("never rounds a count down to zero", () => {
    expect(roundForDisplay(0.1, piece)).toBe(0.25);
  });

  it("rounds counts of ten or more to whole numbers", () => {
    expect(roundForDisplay(12.4, piece)).toBe(12);
  });
});

describe("formatQuantity", () => {
  it("renders quarters as glyphs", () => {
    expect(formatQuantity(0.25)).toBe("¼");
    expect(formatQuantity(1.5)).toBe("1½");
    expect(formatQuantity(2.75)).toBe("2¾");
  });

  it("renders other values as numbers", () => {
    expect(formatQuantity(3)).toBe("3");
    expect(formatQuantity(1.24)).toBe("1.24");
  });

  it("preserves exact base values at factor 1 and renders thirds and eighths accurately", () => {
    const tsp = { dimension: "volume", system: "us", toBase: 4.92892 } as const;
    const cup = { dimension: "volume", system: "us", toBase: 236.588 } as const;

    expect(roundForDisplay(123, gram, 1)).toBe(123);
    expect(formatQuantity(roundForDisplay(0.125, tsp, 1))).toBe("⅛");
    expect(formatQuantity(roundForDisplay(0.125, tsp))).toBe("⅛");
    expect(formatQuantity(roundForDisplay(1 / 3, cup, 1))).toBe("⅓");
    expect(formatQuantity(roundForDisplay(0.3333, cup))).toBe("⅓");
    expect(formatQuantity(roundForDisplay(2 / 3, cup))).toBe("⅔");
    expect(formatQuantity(roundForDisplay(0.375, cup))).toBe("⅜");
    expect(formatQuantity(roundForDisplay(0.625, cup))).toBe("⅝");
    expect(formatQuantity(roundForDisplay(0.875, cup))).toBe("⅞");
    expect(formatQuantity(roundForDisplay(1.125, tsp))).toBe("1⅛");
  });
});

describe("small scaled amounts", () => {
  it("preserves an eighth of a spoon when divided again", () => {
    const tsp = { dimension: "volume", system: "metric", toBase: 5 } as const;
    const scaled = scaleLine({ quantityMin: 0.125, quantityMax: 0.25 }, 0.5);
    expect(roundForDisplay(scaled.quantityMin, tsp, 0.5)).toBe(0.0625);
    expect(roundForDisplay(scaled.quantityMax, tsp, 0.5)).toBe(0.125);
    expect(roundForDisplay(0.025, gram, 0.5)).toBe(0.025);
  });

  it("keeps rounded range endpoints in order around thirds and eighths", () => {
    for (const fraction of [0.125, 1 / 3, 0.375, 0.625, 2 / 3, 0.875]) {
      const centre = roundForDisplay(fraction, tablespoon, 0.5);
      expect(roundForDisplay(fraction - 0.01, tablespoon, 0.5)).toBeLessThanOrEqual(centre);
      expect(roundForDisplay(fraction + 0.01, tablespoon, 0.5)).toBeGreaterThanOrEqual(centre);
    }
  });

  it("scales only the container count without changing the pack", () => {
    const line = { quantityMin: 2, quantityMax: 4, packSize: 400, packUnitId: "g" };
    expect(scaleLine(line, 0.5)).toEqual({ ...line, quantityMin: 1, quantityMax: 2 });
  });

  it("rejects nonsensical serving counts even when their ratio looks valid", () => {
    expect(() => servingsFactor(-2, -4)).toThrow(RangeError);
    expect(() => servingsFactor(null, 0)).toThrow(RangeError);
  });
});
