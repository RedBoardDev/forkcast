import { globalSearchResponseSchema, searchPantry } from "@forkcast/core/contracts";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildIntegrationApp } from "../../../../../app/integration-support/database";
import { bearer, pairDevice } from "../../../../../app/integration-support/pairing";
import { createRecipeVia, sampleRecipe } from "../../../../../app/integration-support/recipes";
import { catalogId } from "../../../../catalog/exposed";

describe("GET /v1/search (PostgreSQL 18 global & natural-language search)", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildIntegrationApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it("handles cross-language, prefix, typo, negation, compound NL and zero-result queries", async () => {
    const { token } = await pairDevice(app);
    const headers = bearer(token);

    const chickenBreastId = catalogId("ingredient", "chicken_breast");
    const zucchiniId = catalogId("ingredient", "zucchini");
    const creamId = catalogId("ingredient", "cream");
    const tomatoId = catalogId("ingredient", "tomato");
    const garlicId = catalogId("ingredient", "garlic");

    const enChickenClean = await createRecipeVia(
      app,
      token,
      sampleRecipe({
        title: "Quick Garlic Chicken & Zucchini Skillet",
        language: "en",
        description: "A cozy comforting weeknight skillet with chicken and zucchini.",
        cuisine: "mediterranean",
        times: { prepMin: 10, cookMin: 15, totalMin: 25 },
        groups: [
          {
            title: null,
            lines: [
              {
                rawText: "400 g chicken breast",
                nameText: "chicken",
                note: null,
                quantityMin: 400,
                quantityMax: null,
                unitId: "g",
                qtyOrigin: "source",
                optional: false,
                ingredientId: chickenBreastId,
                matchStatus: "matched",
                matchConfidence: 1,
              },
              {
                rawText: "2 zucchinis",
                nameText: "zucchini",
                note: null,
                quantityMin: 2,
                quantityMax: null,
                unitId: null,
                qtyOrigin: "source",
                optional: false,
                ingredientId: zucchiniId,
                matchStatus: "matched",
                matchConfidence: 1,
              },
              {
                rawText: "3 garlic cloves",
                nameText: "garlic",
                note: null,
                quantityMin: 3,
                quantityMax: null,
                unitId: null,
                qtyOrigin: "source",
                optional: false,
                ingredientId: garlicId,
                matchStatus: "matched",
                matchConfidence: 1,
              },
            ],
          },
        ],
      }),
    );

    const frChickenCream = await createRecipeVia(
      app,
      token,
      sampleRecipe({
        title: "Poulet à la crème et courgettes",
        language: "fr",
        description: "Un plat bien crémeux et réconfortant.",
        cuisine: "française",
        times: { prepMin: 10, cookMin: 15, totalMin: 25 },
        groups: [
          {
            title: null,
            lines: [
              {
                rawText: "400 g poulet",
                nameText: "poulet",
                note: null,
                quantityMin: 400,
                quantityMax: null,
                unitId: "g",
                qtyOrigin: "source",
                optional: false,
                ingredientId: chickenBreastId,
                matchStatus: "matched",
                matchConfidence: 1,
              },
              {
                rawText: "200 ml crème fraîche",
                nameText: "crème fraîche",
                note: null,
                quantityMin: 200,
                quantityMax: null,
                unitId: "ml",
                qtyOrigin: "source",
                optional: false,
                ingredientId: creamId,
                matchStatus: "matched",
                matchConfidence: 1,
              },
              {
                rawText: "2 courgettes",
                nameText: "courgettes",
                note: null,
                quantityMin: 2,
                quantityMax: null,
                unitId: null,
                qtyOrigin: "source",
                optional: false,
                ingredientId: zucchiniId,
                matchStatus: "matched",
                matchConfidence: 1,
              },
            ],
          },
        ],
      }),
    );

    const bolognaise = await createRecipeVia(
      app,
      token,
      sampleRecipe({
        title: "Pâtes bolognaise maison",
        language: "fr",
        description: "Sauce tomate mijotée longtemps.",
        cuisine: "italienne",
        times: { prepMin: 15, cookMin: 75, totalMin: 90 },
        groups: [
          {
            title: null,
            lines: [
              {
                rawText: "4 tomates",
                nameText: "tomates",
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
            ],
          },
        ],
      }),
    );

    // 1. Cross-language ingredient query: French "poulet" finds English "Chicken" recipe + ingredient hit
    const crossRes = await app.inject({
      method: "GET",
      url: `/v1/search?q=${encodeURIComponent("poulet")}`,
      headers,
    });
    expect(crossRes.statusCode).toBe(200);
    const cross = globalSearchResponseSchema.parse(crossRes.json());
    expect(cross.recipes.map((r) => r.id)).toContain(enChickenClean.id);
    expect(cross.recipes.map((r) => r.id)).toContain(frChickenCream.id);
    expect(cross.ingredients.some((i) => i.key === "chicken")).toBe(true);

    // 2. Compound natural-language query with negation: excludes creamy chicken, keeps clean skillet!
    const nlRes = await app.inject({
      method: "GET",
      url: `/v1/search?q=${encodeURIComponent("un truc rapide et réconfortant avec du poulet et des courgettes sans crème")}`,
      headers,
    });
    expect(nlRes.statusCode).toBe(200);
    const nl = globalSearchResponseSchema.parse(nlRes.json());
    expect(nl.recipes.map((r) => r.id)).toEqual([enChickenClean.id]);
    expect(nl.parsedIntent.includeIngredients.map((i) => i.key)).toContain("chicken");
    expect(nl.parsedIntent.excludeIngredients.map((i) => i.key)).toContain("cream");
    expect(nl.parsedIntent.vibes).toContain("comfort");
    expect(nl.parsedIntent.maxTotalMin).toBe(30);

    const pantry = {
      items: [{ name: "courgettes", quantity: 1, unit: "piece", priority: true }],
      servings: null,
      includeOptional: false,
    };
    const filtered = await app.inject({
      method: "POST",
      url: searchPantry.path,
      headers,
      payload: { pantry, q: "skillet avec du poulet sans crème en 30 min" },
    });
    expect(filtered.statusCode).toBe(200);
    const ranked = searchPantry.response.parse(filtered.json());
    expect(ranked.recipes.map((r) => r.id)).toEqual([enChickenClean.id]);
    expect(ranked.coverage[enChickenClean.id]).toContainEqual(
      expect.objectContaining({
        priority: true,
        status: "short",
        shortfall: { quantity: 1, unit: "piece" },
      }),
    );
    expect(ranked.parsedIntent.excludeIngredients.map((i) => i.key)).toEqual(["cream"]);
    const unfiltered = await app.inject({
      method: "POST",
      url: searchPantry.path,
      headers,
      payload: { pantry },
    });
    expect(unfiltered.statusCode).toBe(200);
    expect(searchPantry.response.parse(unfiltered.json()).recipes.map((r) => r.id)).toEqual(
      expect.arrayContaining([enChickenClean.id, frChickenCream.id]),
    );

    const insufficient = await app.inject({
      method: "POST",
      url: searchPantry.path,
      headers,
      payload: { pantry, readyOnly: true },
    });
    expect(insufficient.statusCode).toBe(200);
    expect(searchPantry.response.parse(insufficient.json()).recipes).toEqual([]);

    // 3. Phonetic / typo rescue: "bolgonese" finds "Pâtes bolognaise maison"
    const typoRes = await app.inject({
      method: "GET",
      url: `/v1/search?q=${encodeURIComponent("bolgonese")}`,
      headers,
    });
    expect(typoRes.statusCode).toBe(200);
    const typo = globalSearchResponseSchema.parse(typoRes.json());
    expect(typo.recipes[0]?.id).toBe(bolognaise.id);

    // 4. As-you-type prefix: "courget" matches zucchini recipes
    const prefixRes = await app.inject({
      method: "GET",
      url: `/v1/search?q=${encodeURIComponent("courget")}`,
      headers,
    });
    expect(prefixRes.statusCode).toBe(200);
    const prefix = globalSearchResponseSchema.parse(prefixRes.json());
    expect(prefix.recipes.length).toBeGreaterThanOrEqual(2);

    // 5. Impossible / adversarial query returns 0 false positives cleanly
    const zeroRes = await app.inject({
      method: "GET",
      url: `/v1/search?q=${encodeURIComponent("homard bleu truffe noire caviar")}`,
      headers,
    });
    expect(zeroRes.statusCode).toBe(200);
    const zero = globalSearchResponseSchema.parse(zeroRes.json());
    expect(zero.recipes).toEqual([]);
  });

  it("folds œufs ligature identically to oeufs and withholds dietary safety flags on unresolved lines", async () => {
    const { token } = await pairDevice(app);
    const headers = bearer(token);

    const eggId = catalogId("ingredient", "egg");
    const tomatoId = catalogId("ingredient", "tomato");
    const garlicId = catalogId("ingredient", "garlic");

    const omelette = await createRecipeVia(
      app,
      token,
      sampleRecipe({
        title: "Omelette aux œufs fermiers",
        language: "fr",
        description: "Simple et rapide.",
        groups: [
          {
            title: null,
            lines: [
              {
                rawText: "4 œufs",
                nameText: "œufs",
                note: null,
                quantityMin: 4,
                quantityMax: null,
                unitId: null,
                qtyOrigin: "source",
                optional: false,
                ingredientId: eggId,
                matchStatus: "matched",
                matchConfidence: 1,
              },
            ],
          },
        ],
      }),
    );

    const safeVegan = await createRecipeVia(
      app,
      token,
      sampleRecipe({
        title: "Salade de tomates à l'ail",
        language: "fr",
        description: "Tomates mûres et ail frais.",
        groups: [
          {
            title: null,
            lines: [
              {
                rawText: "3 tomates",
                nameText: "tomates",
                note: null,
                quantityMin: 3,
                quantityMax: null,
                unitId: null,
                qtyOrigin: "source",
                optional: false,
                ingredientId: tomatoId,
                matchStatus: "matched",
                matchConfidence: 1,
              },
              {
                rawText: "1 gousse d'ail",
                nameText: "ail",
                note: null,
                quantityMin: 1,
                quantityMax: null,
                unitId: "clove",
                qtyOrigin: "source",
                optional: false,
                ingredientId: garlicId,
                matchStatus: "matched",
                matchConfidence: 1,
              },
            ],
          },
        ],
      }),
    );

    const unresolvedAllergen = await createRecipeVia(
      app,
      token,
      sampleRecipe({
        title: "Soupe aux tomates et brocciu inconnu",
        language: "fr",
        description: "Contient un ingrédient non résolu.",
        groups: [
          {
            title: null,
            lines: [
              {
                rawText: "3 tomates",
                nameText: "tomates",
                note: null,
                quantityMin: 3,
                quantityMax: null,
                unitId: null,
                qtyOrigin: "source",
                optional: false,
                ingredientId: tomatoId,
                matchStatus: "matched",
                matchConfidence: 1,
              },
              {
                rawText: "150 g brocciu corse",
                nameText: "brocciu corse",
                note: null,
                quantityMin: 150,
                quantityMax: null,
                unitId: "g",
                qtyOrigin: "source",
                optional: false,
                ingredientId: null,
                matchStatus: "unmatched",
                matchConfidence: null,
              },
            ],
          },
        ],
      }),
    );

    // (a) "œufs" and "oeufs" both find the egg recipe
    const ligatureRes = await app.inject({
      method: "GET",
      url: `/v1/search?q=${encodeURIComponent("œufs")}`,
      headers,
    });
    expect(ligatureRes.statusCode).toBe(200);
    expect(globalSearchResponseSchema.parse(ligatureRes.json()).recipes.map((r) => r.id)).toContain(
      omelette.id,
    );

    const asciiRes = await app.inject({
      method: "GET",
      url: `/v1/search?q=${encodeURIComponent("oeufs")}`,
      headers,
    });
    expect(asciiRes.statusCode).toBe(200);
    expect(globalSearchResponseSchema.parse(asciiRes.json()).recipes.map((r) => r.id)).toContain(
      omelette.id,
    );

    // (b) Hard dietary filters exclude recipes with unresolved ingredients while keeping safe resolved ones
    for (const query of ["sans produits laitiers", "sans gluten", "végétarien", "vegan"]) {
      const res = await app.inject({
        method: "GET",
        url: `/v1/search?q=${encodeURIComponent(query)}`,
        headers,
      });
      expect(res.statusCode).toBe(200);
      const ids = globalSearchResponseSchema.parse(res.json()).recipes.map((r) => r.id);
      expect(ids, query).toContain(safeVegan.id);
      expect(ids, query).not.toContain(unresolvedAllergen.id);
    }
  });
});
