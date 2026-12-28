import { pageSchema, recipeSummarySchema } from "@forkcast/core/contracts";
import { describe, expect, it } from "vitest";
import {
  buildIntegrationApp,
  integrationDb,
} from "../../../../../app/integration-support/database";
import { bearer, pairDevice } from "../../../../../app/integration-support/pairing";
import { createRecipeVia, sampleRecipe } from "../../../../../app/integration-support/recipes";
import { catalogId } from "../../../../catalog/exposed";

const recipePage = pageSchema(recipeSummarySchema);
const RECIPE_COUNT = 37;

describe("GET /v1/recipes", () => {
  it.each(["recent", "title"] as const)(
    "pages with sort=%s and returns every recipe once, in order",
    async (sort) => {
      const app = await buildIntegrationApp();
      const phone = await pairDevice(app);
      const created = [];
      for (let index = 0; index < RECIPE_COUNT; index++) {
        // Several recipes share a title and a timestamp, so the id tie-break is exercised.
        const title = `Recette ${String(index % 12).padStart(2, "0")}`;
        created.push(await createRecipeVia(app, phone.token, sampleRecipe({ title })));
      }
      const shared = new Date("2026-12-01T10:00:00.000Z");
      await integrationDb.prisma.recipe.updateMany({
        where: { id: { in: created.slice(0, 10).map((recipe) => recipe.id) } },
        data: { updatedAt: shared },
      });

      const seen = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const query: string = cursor === null ? "" : `&cursor=${cursor}`;
        const response = await app.inject({
          method: "GET",
          url: `/v1/recipes?sort=${sort}&limit=10${query}`,
          headers: bearer(phone.token),
        });
        expect(response.statusCode).toBe(200);
        const page = recipePage.parse(response.json());
        seen.push(...page.items);
        cursor = page.nextCursor;
        pages++;
      } while (cursor !== null && pages < 10);

      expect(pages).toBe(4);
      expect(seen).toHaveLength(RECIPE_COUNT);
      expect(new Set(seen.map((recipe) => recipe.id)).size).toBe(RECIPE_COUNT);
      const keys = seen.map((recipe) => (sort === "recent" ? recipe.updatedAt : recipe.title));
      const sorted = [...keys].sort();
      expect(keys).toEqual(sort === "recent" ? sorted.reverse() : sorted);
    },
  );

  it("sorts the entire matching library before paging beyond 1,000 hits", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const headers = bearer(phone.token);
    await integrationDb.prisma.$executeRaw`
      WITH inserted AS (
        INSERT INTO recipe (title, language, origin, cuisine, is_favorite)
        SELECT 'Gâteau ' || lpad(n::text, 4, '0'), 'fr', 'manual', 'Française', n > 1
        FROM generate_series(1, 1002) AS n
        RETURNING id, title
      )
      INSERT INTO recipe_search (
        recipe_id, language, fts_config, title_norm, search_trgm_text, tsv_lang, tsv_simple
      )
      SELECT id, 'fr', 'fts_fr', lower(title), lower(title),
        to_tsvector('fts_fr', title), to_tsvector('fts_simple', title)
      FROM inserted
    `;
    const list = async (q: string, cursor?: string | null) => {
      const response = await app.inject({
        method: "GET",
        url: "/v1/recipes",
        query: {
          q,
          sort: "title",
          cuisine: "francaise",
          limit: "1",
          ...(cursor ? { cursor } : {}),
        },
        headers,
      });
      expect(response.statusCode).toBe(200);
      return recipePage.parse(response.json());
    };
    for (const q of ["gateau", ""]) {
      const first = await list(q);
      expect(first.items[0]?.title).toBe("Gâteau 0001");
      expect(first.nextCursor).not.toBeNull();
      const second = await list(q, first.nextCursor);
      expect(second.items[0]?.title).toBe("Gâteau 0002");
    }
  });

  it("paginates full-text and typo hits together without duplicating exact matches", async () => {
    const app = await buildIntegrationApp();
    const { token } = await pairDevice(app);
    const exact = await createRecipeVia(app, token, sampleRecipe({ title: "Z Vermicello" }));
    const typo = await createRecipeVia(app, token, sampleRecipe({ title: "A Vermicellx" }));
    for (const sort of ["title", "relevance"]) {
      const list = async (cursor?: string | null) => {
        const response = await app.inject({
          method: "GET",
          url: "/v1/recipes",
          headers: bearer(token),
          query: { q: "vermicello", sort, limit: "1", ...(cursor ? { cursor } : {}) },
        });
        expect(response.statusCode).toBe(200);
        return recipePage.parse(response.json());
      };
      const first = await list();
      expect(first.nextCursor).not.toBeNull();
      const last = await list(first.nextCursor);
      expect(last.nextCursor).toBeNull();
      expect([first.items[0]?.id, last.items[0]?.id]).toEqual(
        sort === "title" ? [typo.id, exact.id] : [exact.id, typo.id],
      );
    }
  });

  it("returns summaries of personal recipes only", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const mine = await createRecipeVia(app, phone.token);
    await integrationDb.prisma.recipe.create({
      data: {
        title: "Catalog dish",
        language: "en",
        origin: "captured",
        scope: "catalog",
        catalogStatus: "active",
        sourceUrl: "https://example.org/dish",
        license: "CC-BY-4.0",
        attribution: "Example",
      },
    });

    const response = await app.inject({
      method: "GET",
      url: "/v1/recipes",
      headers: bearer(phone.token),
    });
    expect(recipePage.parse(response.json())).toEqual({
      items: [
        {
          id: mine.id,
          title: mine.title,
          cuisine: mine.cuisine,
          servings: mine.servings,
          totalMin: mine.times.totalMin,
          rating: null,
          isFavorite: false,
          toCook: false,
          cookCount: 0,
          sourceKind: mine.source.kind,
          imageAssetId: null,
          imageThumbhash: null,
          tags: [],
          collectionIds: [],
          updatedAt: mine.updatedAt,
        },
      ],
      nextCursor: null,
    });
  });

  it("rejects a cursor from the other sort with 400", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    for (let index = 0; index < 2; index++) await createRecipeVia(app, phone.token);
    const first = recipePage.parse(
      (
        await app.inject({
          method: "GET",
          url: "/v1/recipes?sort=recent&limit=1",
          headers: bearer(phone.token),
        })
      ).json(),
    );
    const response = await app.inject({
      method: "GET",
      url: `/v1/recipes?sort=title&cursor=${first.nextCursor}`,
      headers: bearer(phone.token),
    });
    expect(response.statusCode).toBe(400);
  });

  it("uses recipe_search for unaccented, cross-language q and ranks with sort=relevance", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const headers = bearer(phone.token);

    const chickenBreastId = catalogId("ingredient", "chicken_breast");
    const tomatoId = catalogId("ingredient", "tomato");
    const garlicId = catalogId("ingredient", "garlic");

    const titleMatch = await createRecipeVia(
      app,
      phone.token,
      sampleRecipe({
        title: "Poulet rôti aux herbes",
        language: "fr",
        description: "Poulet doré au four.",
        times: { prepMin: 15, cookMin: 60, totalMin: 75 },
        groups: [
          {
            title: null,
            lines: [
              {
                rawText: "1 poulet fermier",
                nameText: "poulet",
                note: null,
                quantityMin: 1,
                quantityMax: null,
                unitId: "piece",
                qtyOrigin: "source",
                optional: false,
                ingredientId: chickenBreastId,
                matchStatus: "matched",
                matchConfidence: 1,
              },
            ],
          },
        ],
      }),
    );

    const englishCrossLang = await createRecipeVia(
      app,
      phone.token,
      sampleRecipe({
        title: "Weeknight Tomato Garlic Bowl",
        language: "en",
        description: "Topped with diced chicken breast.",
        times: { prepMin: 10, cookMin: 15, totalMin: 25 },
        groups: [
          {
            title: null,
            lines: [
              {
                rawText: "4 tomatoes",
                nameText: "tomatoes",
                note: null,
                quantityMin: 4,
                quantityMax: null,
                unitId: null,
                qtyOrigin: "source",
                optional: false,
                ingredientId: tomatoId,
                matchStatus: "matched",
                matchConfidence: 1,
              },
              {
                rawText: "2 cloves garlic",
                nameText: "garlic",
                note: null,
                quantityMin: 2,
                quantityMax: null,
                unitId: "clove",
                qtyOrigin: "source",
                optional: false,
                ingredientId: garlicId,
                matchStatus: "matched",
                matchConfidence: 1,
              },
              {
                rawText: "100 g chicken breast",
                nameText: "chicken breast",
                note: null,
                quantityMin: 100,
                quantityMax: null,
                unitId: "g",
                qtyOrigin: "source",
                optional: true,
                ingredientId: chickenBreastId,
                matchStatus: "matched",
                matchConfidence: 1,
              },
            ],
          },
        ],
      }),
    );

    const accented = await createRecipeVia(
      app,
      phone.token,
      sampleRecipe({
        title: "Ragoût doré maison",
        language: "fr",
        description: "Mijoté lentement.",
        times: { prepMin: 10, cookMin: 45, totalMin: 55 },
      }),
    );

    // Make the weaker cross-language match newer so sort=recent would put it first,
    // proving sort=relevance actually uses search ranking rather than falling back to recent.
    await integrationDb.prisma.recipe.update({
      where: { id: titleMatch.id },
      data: { updatedAt: new Date("2026-01-01T00:00:00.000Z") },
    });
    await integrationDb.prisma.recipe.update({
      where: { id: englishCrossLang.id },
      data: { updatedAt: new Date("2026-12-10T00:00:00.000Z") },
    });

    // Unaccented query matches accented French title via fts_fr unaccent
    const unaccentedRes = await app.inject({
      method: "GET",
      url: `/v1/recipes?q=${encodeURIComponent("ragout dore")}`,
      headers,
    });
    expect(unaccentedRes.statusCode).toBe(200);
    expect(recipePage.parse(unaccentedRes.json()).items.map((r) => r.id)).toEqual([accented.id]);

    // Cross-language query with sort=relevance ranks title+primary match ahead of newer peripheral match
    const relPage1Res = await app.inject({
      method: "GET",
      url: `/v1/recipes?q=${encodeURIComponent("poulet")}&sort=relevance&limit=1`,
      headers,
    });
    expect(relPage1Res.statusCode).toBe(200);
    const relPage1 = recipePage.parse(relPage1Res.json());
    expect(relPage1.items.map((r) => r.id)).toEqual([titleMatch.id]);
    expect(relPage1.nextCursor).not.toBeNull();

    const relPage2Res = await app.inject({
      method: "GET",
      url: `/v1/recipes?q=${encodeURIComponent("poulet")}&sort=relevance&limit=1&cursor=${relPage1.nextCursor}`,
      headers,
    });
    expect(relPage2Res.statusCode).toBe(200);
    const relPage2 = recipePage.parse(relPage2Res.json());
    expect(relPage2.items.map((r) => r.id)).toEqual([englishCrossLang.id]);
    expect(relPage2.nextCursor).toBeNull();

    // Filters compose with q + sort=relevance
    const filteredRelRes = await app.inject({
      method: "GET",
      url: `/v1/recipes?q=${encodeURIComponent("poulet")}&sort=relevance&maxTime=30`,
      headers,
    });
    expect(filteredRelRes.statusCode).toBe(200);
    expect(recipePage.parse(filteredRelRes.json()).items.map((r) => r.id)).toEqual([
      englishCrossLang.id,
    ]);
  });
});
