import {
  collectionSummarySchema,
  cookLogSchema,
  globalSearchResponseSchema,
  libraryFacetsSchema,
  pageSchema,
  recipeSummarySchema,
} from "@forkcast/core/contracts";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildIntegrationApp, integrationDb } from "../../../../app/integration-support/database";
import { bearer, pairDevice } from "../../../../app/integration-support/pairing";
import { createRecipeVia, sampleRecipe } from "../../../../app/integration-support/recipes";

describe("library routes (facets, collections, tags, flags, cook logs, filters)", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildIntegrationApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it("manages collections, tags, recipe flags, cook logs and filters recipes cleanly", async () => {
    const { token } = await pairDevice(app);
    const headers = bearer(token);

    const fast = await createRecipeVia(
      app,
      token,
      sampleRecipe({
        title: "Salade rapide",
        cuisine: "méditerranéenne",
        times: { prepMin: 10, cookMin: 0, totalMin: 10 },
      }),
    );
    const slow = await createRecipeVia(
      app,
      token,
      sampleRecipe({
        title: "Ragoût d'hiver",
        cuisine: "française",
        times: { prepMin: 20, cookMin: 90, totalMin: 110 },
      }),
    );

    const colRes = await app.inject({
      method: "POST",
      url: "/v1/collections",
      headers,
      payload: { name: "Semaine express", emoji: "⚡" },
    });
    expect(colRes.statusCode).toBe(201);
    const collection = collectionSummarySchema.parse(colRes.json());

    const linkCol = await app.inject({
      method: "PUT",
      url: `/v1/recipes/${fast.id}/collections`,
      headers,
      payload: { collectionIds: [collection.id] },
    });
    expect(linkCol.statusCode).toBe(200);

    const flagRes = await app.inject({
      method: "PATCH",
      url: `/v1/recipes/${fast.id}/flags`,
      headers,
      payload: { isFavorite: true, toCook: true, rating: 5 },
    });
    expect(flagRes.statusCode).toBe(200);
    expect(flagRes.json()).toMatchObject({ isFavorite: true, toCook: true, rating: 5 });

    const logRes = await app.inject({
      method: "POST",
      url: `/v1/recipes/${slow.id}/cook-logs`,
      headers,
      payload: { rating: 4, note: "Parfait le dimanche", servings: 6 },
    });
    expect(logRes.statusCode).toBe(201);
    const log = cookLogSchema.parse(logRes.json());
    expect(log.rating).toBe(4);
    expect(log.note).toBe("Parfait le dimanche");

    const facetsRes = await app.inject({ method: "GET", url: "/v1/library/facets", headers });
    expect(facetsRes.statusCode).toBe(200);
    const facets = libraryFacetsSchema.parse(facetsRes.json());
    expect(facets.counts).toMatchObject({ all: 2, favorites: 1, toCook: 1 });
    expect(facets.cuisines).toEqual(["française", "méditerranéenne"]);
    expect(facets.collections[0]).toMatchObject({ id: collection.id, recipeCount: 1 });
    expect(facets.tags.filter((t) => t.kind === "season")).toHaveLength(4);

    const summerTag = facets.tags.find((t) => t.kind === "season" && t.name === "summer");
    expect(summerTag).toBeDefined();
    if (summerTag !== undefined) {
      await app.inject({
        method: "PUT",
        url: `/v1/recipes/${fast.id}/tags`,
        headers,
        payload: { tagIds: [summerTag.id] },
      });
    }

    const filteredRes = await app.inject({
      method: "GET",
      url: `/v1/recipes?favorite=true&maxTime=20&season=summer&collectionId=${collection.id}&sort=quickest`,
      headers,
    });
    expect(filteredRes.statusCode).toBe(200);
    const filtered = pageSchema(recipeSummarySchema).parse(filteredRes.json());
    expect(filtered.items.map((r) => r.id)).toEqual([fast.id]);
    expect(filtered.items[0]?.isFavorite).toBe(true);
    expect(filtered.items[0]?.rating).toBe(5);

    const byCookedRes = await app.inject({
      method: "GET",
      url: "/v1/recipes?sort=cooked",
      headers,
    });
    expect(byCookedRes.statusCode).toBe(200);
    const byCooked = pageSchema(recipeSummarySchema).parse(byCookedRes.json());
    expect(byCooked.items[0]?.id).toBe(slow.id);
    expect(byCooked.items[0]?.cookCount).toBe(1);
  });

  it("refreshes linked recipe search text after a rename and a deletion", async () => {
    const { token } = await pairDevice(app);
    const headers = bearer(token);
    const search = async (q: string) => {
      const result = await app.inject({ method: "GET", url: "/v1/search", query: { q }, headers });
      expect(result.statusCode).toBe(200);
      return globalSearchResponseSchema.parse(result.json());
    };
    const create = async (name: string) => {
      const res = await app.inject({
        method: "POST",
        url: "/v1/collections",
        payload: { name },
        headers,
      });
      expect(res.statusCode).toBe(201);
      return collectionSummarySchema.parse(res.json());
    };
    const first = await create("Bœufestival");
    const second = await create("Picnics");
    const recipe = await createRecipeVia(
      app,
      token,
      sampleRecipe({
        collectionIds: [first.id, second.id],
      }),
    );
    expect((await search("boeufestival")).collections[0]?.id).toBe(first.id);
    expect((await search("boeufestival")).recipes[0]?.id).toBe(recipe.id);
    const url = `/v1/collections/${first.id}`;
    const rename = await app.inject({
      method: "PATCH",
      url,
      headers,
      payload: { name: "Anniversaires" },
    });
    expect(rename.statusCode).toBe(200);
    expect((await search("boeufestival")).recipes).toEqual([]);
    expect((await search("anniversaires")).recipes[0]?.id).toBe(recipe.id);
    expect((await app.inject({ method: "DELETE", url, headers })).statusCode).toBe(204);
    expect((await search("anniversaires")).recipes).toEqual([]);
    for (const q of ["picnics", "camille", "tarte"]) {
      expect((await search(q)).recipes[0]?.id, q).toBe(recipe.id);
    }
  });

  it("serializes concurrent replacements of a recipe's tag set", async () => {
    const { token } = await pairDevice(app);
    const headers = bearer(token);
    const recipe = await createRecipeVia(app, token);
    const tags = await integrationDb.prisma.tag.findMany({ where: { kind: "season" } });
    const results = await Promise.all(
      tags.map((tag) =>
        app.inject({
          method: "PUT",
          url: `/v1/recipes/${recipe.id}/tags`,
          headers,
          payload: { tagIds: [tag.id] },
        }),
      ),
    );
    expect(results.map((result) => result.statusCode)).toEqual([200, 200, 200, 200]);
    const links = await integrationDb.prisma.recipeTag.findMany({ where: { recipeId: recipe.id } });
    expect(links).toHaveLength(1);
    const tag = tags.find(({ id }) => id === links[0]?.tagId);
    const [indexed] = await integrationDb.prisma.$queryRaw<{ season_tags: string[] }[]>`
      SELECT season_tags FROM recipe_search WHERE recipe_id = ${recipe.id}::uuid
    `;
    expect(indexed?.season_tags).toContain(tag?.name);
  });

  it("rejects personal mutations on catalog-scope recipes with 404", async () => {
    const { token } = await pairDevice(app);
    const headers = bearer(token);

    const catalogRecipe = await integrationDb.prisma.recipe.create({
      data: {
        title: "Catalog Reference Dish",
        language: "en",
        origin: "captured",
        scope: "catalog",
        catalogStatus: "active",
        sourceUrl: "https://example.org/catalog-dish",
        license: "CC-BY-4.0",
        attribution: "Example Author",
      },
      select: { id: true, version: true },
    });

    const colRes = await app.inject({
      method: "POST",
      url: "/v1/collections",
      headers,
      payload: { name: "Mes favoris" },
    });
    expect(colRes.statusCode).toBe(201);
    const collection = collectionSummarySchema.parse(colRes.json());

    const tagRes = await app.inject({
      method: "POST",
      url: "/v1/tags",
      headers,
      payload: { name: "Test tag" },
    });
    expect(tagRes.statusCode).toBe(201);
    const tagId = (tagRes.json() as { id: string }).id;

    const calls = [
      {
        method: "PATCH" as const,
        url: `/v1/recipes/${catalogRecipe.id}`,
        payload: { ...sampleRecipe(), version: catalogRecipe.version },
      },
      { method: "DELETE" as const, url: `/v1/recipes/${catalogRecipe.id}` },
      {
        method: "PATCH" as const,
        url: `/v1/recipes/${catalogRecipe.id}/flags`,
        payload: { isFavorite: true },
      },
      {
        method: "PUT" as const,
        url: `/v1/recipes/${catalogRecipe.id}/collections`,
        payload: { collectionIds: [collection.id] },
      },
      {
        method: "PUT" as const,
        url: `/v1/recipes/${catalogRecipe.id}/tags`,
        payload: { tagIds: [tagId] },
      },
      {
        method: "POST" as const,
        url: `/v1/recipes/${catalogRecipe.id}/cook-logs`,
        payload: { rating: 5, note: "Great", servings: 2 },
      },
      { method: "GET" as const, url: `/v1/recipes/${catalogRecipe.id}/cook-logs` },
    ];

    for (const call of calls) {
      const res = await app.inject({ ...call, headers });
      expect(res.statusCode, `${call.method} ${call.url}`).toBe(404);
    }
  });
});
