import { isIngredientHeadingLine, MAX_PASTE_BATCH, preparePasteBatch } from "./paste-utils";

describe("paste-utils", () => {
  it("recognizes French and English heading lines to skip during paste", () => {
    expect(isIngredientHeadingLine("Ingrédients:")).toBe(true);
    expect(isIngredientHeadingLine("Ingredients :")).toBe(true);
    expect(isIngredientHeadingLine("Pour la sauce:")).toBe(true);
    expect(isIngredientHeadingLine("For the glaze :")).toBe(true);
    expect(isIngredientHeadingLine("## Pâte")).toBe(true);

    expect(isIngredientHeadingLine("200 g de farine")).toBe(false);
    expect(isIngredientHeadingLine("1 pincée de sel")).toBe(false);
    expect(isIngredientHeadingLine("Sel et poivre")).toBe(false);
  });

  it("filters headings and preserves excess lines beyond 100 without discarding them", () => {
    const many = Array.from({ length: 105 }, (_, i) => `${i + 1} g farine`);
    const raw = ["Ingrédients:", "Pour la pâte :", ...many].join("\n");

    const batch = preparePasteBatch(raw);
    expect(batch.skippedHeadings).toBe(2);
    expect(batch.batchLines).toHaveLength(MAX_PASTE_BATCH);
    expect(batch.batchLines[0]).toBe("1 g farine");
    expect(batch.batchLines[99]).toBe("100 g farine");
    expect(batch.remainingCount).toBe(5);
    expect(batch.remainingText.split("\n")).toEqual([
      "101 g farine",
      "102 g farine",
      "103 g farine",
      "104 g farine",
      "105 g farine",
    ]);
  });
});
