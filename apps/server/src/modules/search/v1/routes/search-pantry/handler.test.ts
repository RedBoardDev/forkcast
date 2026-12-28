import { randomUUID } from "node:crypto";
import { searchPantry } from "@forkcast/core/contracts";
import { buildCatalogIndex, createPantryMatcher, parseNaturalQuery } from "@forkcast/core/domain";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../../../../../app/build-app";
import { createNoopCaptureQueue, fakeDb, testConfig } from "../../../../../app/test-support";
import { Prisma } from "../../../../../infra/db/generated/client";
import * as auth from "../../../../../lib/auth/authenticate-device";
import { readCatalogSeed } from "../../../../catalog/exposed";
import * as indexer from "../../engine/indexer";
import * as search from "../../engine/search-db-access";
import * as pantryDb from "./db-access";

const seed = readCatalogSeed();
const catalog = buildCatalogIndex(
  seed.ingredients.map((record) => ({
    ...record,
    id: record.key,
    parentId: record.parentKey ?? null,
    idf: 1,
    aliases: record.aliases.map((alias) => ({ ...alias, nameNorm: alias.name })),
  })),
  "fr",
);

afterEach(() => {
  vi.restoreAllMocks();
});
describe("pantry queries using the shipped ingredient catalog", () => {
  it("asks the user to check ambiguous crème fraîche instead of selecting a catalog entry", () => {
    const parsed = parseNaturalQuery("crème fraîche", catalog);
    expect(parsed.includeIngredients).toEqual([]);
    expect(parsed.vibes).toEqual([]);
    expect(parsed.residualTokens).toEqual(["creme", "fraiche"]);
    const match = createPantryMatcher(
      {
        items: [{ name: "crème fraîche", quantity: 200, unit: "ml", priority: false }],
        includeOptional: false,
        servings: null,
      },
      catalog,
      seed.units,
      [],
    );
    const needs = match({
      servings: 2,
      lines: [
        {
          id: "line",
          name: "crème",
          ingredientId: "cream",
          optional: false,
          unitId: "ml",
          unitRaw: null,
          quantityMin: 100,
          quantityMax: null,
          packSize: null,
          packUnitId: null,
          estimated: false,
        },
      ],
    });
    expect(needs).toMatchObject([{ status: "check", shortfall: null }]);
  });
  it("extracts stock and exclusions without treating a French conjunction as corn", () => {
    const parsed = parseNaturalQuery(
      "Il me reste 300 g de poulet et des courgettes, mais sans lait, crème ni beurre en 20 min",
      catalog,
    );
    expect(parsed.includeIngredients.map((i) => i.key)).toEqual(["chicken", "zucchini"]);
    expect(parsed.excludeIngredients.map((i) => i.key)).toEqual(["milk", "cream", "butter"]);
    expect(parsed.residualTokens).toEqual([]);
    expect(parsed.maxTotalMin).toBe(20);
    expect(
      parseNaturalQuery("maïs en 15 min", catalog).includeIngredients.map((i) => i.key),
    ).toEqual(["corn"]);
  });
  it("combines a residual dish name with hard filters for full text and typo recovery", async () => {
    const db = fakeDb();
    const query = vi.spyOn(db.prisma, "$queryRawUnsafe").mockResolvedValue([]);
    await search.searchRankedRecipeIds(
      db,
      { q: "skillet avec du poulet sans crème en 30 min", lang: "fr", limit: null },
      catalog,
    );
    expect(query).toHaveBeenCalledTimes(2);
    for (const [sql, term, ...params] of query.mock.calls) {
      expect(term).toBe("skillet");
      expect(params).toContainEqual(["cream"]);
      expect(params).toContainEqual(["chicken"]);
      expect(params).toContain(30);
      expect(sql).toContain('rs."ingredient_ids" &&');
      expect(sql).toContain('NOT (rs."ingredient_ids"');
      expect(sql).not.toContain(" LIMIT ");
    }
  });
  it("selects a Finnish recipe beyond the first batch and returns only its visible coverage", async () => {
    const db = fakeDb();
    const ids = Array.from({ length: 129 }, () => randomUUID());
    const best = ids[128];
    if (!best) throw new Error("Missing best candidate");
    vi.spyOn(auth, "authenticateDevice").mockResolvedValue({ kind: "device", id: "fixture" });
    vi.spyOn(indexer, "loadSearchCatalog").mockResolvedValue(catalog);
    vi.spyOn(pantryDb, "findPantryMeasures").mockResolvedValue(
      seed.units.map((u) => ({ ...u, conversions: [] })),
    );
    vi.spyOn(db.prisma, "$queryRawUnsafe").mockResolvedValue(ids.map((id) => ({ id })));
    const batches = vi.spyOn(pantryDb, "findPantryRecipes");
    for (const batch of [ids.slice(0, 128), ids.slice(128)]) {
      batches.mockResolvedValueOnce(
        batch.map((id) => ({
          id,
          servings: 2,
          lines: [
            {
              id,
              ingredientId: null,
              nameText: "kananmuna",
              matchStatus: "unmatched",
              note: null,
              rawText: "kananmuna",
              unitId: "piece",
              unitRaw: null,
              optional: false,
              qtyOrigin: "source",
              packSize: null,
              packUnitId: null,
              quantityMax: null,
              quantityMin: new Prisma.Decimal(id === best ? 2 : 4),
            },
          ],
        })),
      );
    }
    const summaries = vi
      .spyOn(search, "hydrateRecipeSummaries")
      .mockImplementation(async (_db, selected) =>
        selected.map((id) => ({
          id,
          title: "Munakas",
          cuisine: null,
          servings: 2,
          totalMin: 12,
          rating: null,
          isFavorite: false,
          toCook: false,
          cookCount: 0,
          sourceKind: null,
          imageAssetId: null,
          imageThumbhash: null,
          tags: [],
          collectionIds: [],
          updatedAt: new Date().toISOString(),
        })),
      );
    const app = await buildApp({
      db,
      config: testConfig(),
      captureQueue: createNoopCaptureQueue(),
    });
    try {
      const response = await app.inject({
        method: "POST",
        url: searchPantry.path,
        payload: {
          limit: 1,
          pantry: {
            items: [{ name: "œufs", quantity: 2, unit: "piece", priority: true }],
            servings: 2,
            includeOptional: false,
          },
        },
      });
      expect(response.statusCode).toBe(200);
      const result = searchPantry.response.parse(response.json());
      expect(batches).toHaveBeenCalledTimes(2);
      expect(summaries).toHaveBeenCalledWith(db, [best]);
      expect(result.recipes.map((recipe) => recipe.id)).toEqual([best]);
      expect(result.coverage).toEqual({
        [best]: [{ name: "œuf", status: "enough", priority: true, shortfall: null }],
      });
    } finally {
      await app.close();
    }
  });
});
