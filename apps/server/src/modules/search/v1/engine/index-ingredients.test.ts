import { buildCatalogIndex } from "@forkcast/core/domain";
import { describe, expect, it } from "vitest";
import { readCatalogSeed } from "../../../catalog/exposed";
import { indexIngredients } from "./index-ingredients";

const rows = readCatalogSeed().ingredients.map((row) => ({
  ...row,
  id: row.key,
  idf: 1,
  parentId: row.parentKey ?? null,
  aliases: row.aliases.map((alias) => ({ ...alias, nameNorm: alias.name })),
}));
const catalog = { ...buildCatalogIndex(rows, "fr"), unverifiedIds: new Set<string>() };
const milk = {
  ingredientId: "milk",
  matchStatus: "matched",
  nameText: "lait entier",
  rawText: "250 ml de lait entier",
  note: null,
  optional: false,
};

describe("ingredient projection for recipe search", () => {
  it("uses the variant for direct queries and retains its parent for broader queries", () => {
    const data = indexIngredients([{ ...milk, optional: true }, milk], "riz au lait", catalog);
    expect([...data.directKeys]).toEqual(["whole_milk"]);
    expect(data.expandedKeys).toEqual(new Set(["whole_milk", "milk"]));
    expect(data.titleIngIds).toEqual(data.expandedIngIds);
    expect(data.primaryIngIds).toEqual(data.expandedIngIds);
    expect(data.unresolvedIngredientCount).toBe(0);
  });
  it("retains the words for removed or restricted links without generating a direct match", () => {
    const data = indexIngredients(
      [
        { ...milk, matchStatus: "manual", ingredientId: null },
        { ...milk, note: "ou du lait végétal" },
        { ...milk, matchStatus: "ambiguous" },
      ],
      "riz au lait",
      catalog,
    );
    expect(data.directIngIds.size).toBe(0);
    expect(data.expandedKeys.size).toBe(0);
    expect(data.terms).toEqual(new Set(["lait entier"]));
    expect(data.unresolvedIngredientCount).toBe(3);
  });
  it("separates search discovery from dietary certainty and honors an explicit parent", () => {
    const data = indexIngredients(
      [
        { ...milk, matchStatus: "manual" },
        { ...milk, matchStatus: "unmatched", ingredientId: null },
      ],
      "gratin",
      { ...catalog, unverifiedIds: new Set(["milk"]) },
    );
    expect(data.directIngIds).toEqual(new Set(["milk", "whole_milk"]));
    expect(data.titleIngIds.size).toBe(0);
    expect(data.unresolvedIngredientCount).toBe(2);
  });
});
