import { errorEnvelopeSchema, matchIngredientsResponseSchema } from "@forkcast/core/contracts";
import { describe, expect, it } from "vitest";
import { buildIntegrationApp } from "../../../../../app/integration-support/database";
import { bearer, pairDevice } from "../../../../../app/integration-support/pairing";
import { catalogId } from "../../../exposed";

describe("POST /v1/ingredients/match", () => {
  it("requires authentication", async () => {
    const app = await buildIntegrationApp();
    const response = await app.inject({
      method: "POST",
      url: "/v1/ingredients/match",
      payload: { lines: ["200 g de farine"] },
    });
    expect(response.statusCode).toBe(401);
    expect(errorEnvelopeSchema.parse(response.json()).code).toBe("UNAUTHENTICATED");
  });

  it("rejects an empty lines batch with 400", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const response = await app.inject({
      method: "POST",
      url: "/v1/ingredients/match",
      headers: bearer(phone.token),
      payload: { lines: [] },
    });
    expect(response.statusCode).toBe(400);
    expect(errorEnvelopeSchema.parse(response.json()).code).toBe("VALIDATION");
  });

  it("parses and matches a batched multilingual ingredient list with exact, ambiguous, fuzzy, and unmatched results", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);

    const response = await app.inject({
      method: "POST",
      url: "/v1/ingredients/match",
      headers: bearer(phone.token),
      payload: {
        language: "fr",
        lines: [
          "200 g de farine",
          "2 × 400 g boîtes de tomates",
          "20 cl de crème fraîche",
          "100 g de parmesa",
          "1 verre de lait",
          "2 c. à s. d'huile d'olive (facultatif)",
          "sel QS",
          "100 g de kryptonite",
        ],
      },
    });

    expect(response.statusCode).toBe(200);
    const body = matchIngredientsResponseSchema.parse(response.json());
    expect(body.items).toHaveLength(8);

    // 0: Exact unambiguous match
    expect(body.items[0]).toMatchObject({
      rawText: "200 g de farine",
      nameText: "farine",
      quantityMin: 200,
      unitId: "g",
      bestMatchId: catalogId("ingredient", "flour"),
      matchStatus: "matched",
    });
    expect(body.items[0]?.candidates[0]).toMatchObject({
      id: catalogId("ingredient", "flour"),
      key: "flour",
      exact: true,
      score: 1,
    });

    // 1: Pack syntax + exact match
    expect(body.items[1]).toMatchObject({
      quantityMin: 2,
      unitId: "can",
      packSize: 400,
      packUnitId: "g",
      nameText: "tomates",
      bestMatchId: catalogId("ingredient", "tomato"),
      matchStatus: "matched",
    });

    // 2: Ambiguous alias shared by `cream` and `creme_fraiche`
    expect(body.items[2]).toMatchObject({
      quantityMin: 20,
      unitId: "cl",
      nameText: "crème fraîche",
      bestMatchId: null,
      matchStatus: "ambiguous",
    });
    expect(body.items[2]?.candidates.map((c) => c.key).sort()).toEqual(["cream", "creme_fraiche"]);

    // 3: Fuzzy pg_trgm typo rescue ("parmesa" -> parmesan)
    expect(body.items[3]?.candidates.length).toBeGreaterThanOrEqual(1);
    expect(body.items[3]?.candidates.length).toBeLessThanOrEqual(3);
    expect(body.items[3]?.candidates[0]?.key).toBe("parmesan");
    expect(body.items[3]?.bestMatchId).toBe(catalogId("ingredient", "parmesan"));
    expect(body.items[3]?.matchStatus).toBe("matched");

    // 4: Unrecognized unit preserved in unitRaw + exact ingredient match
    expect(body.items[4]).toMatchObject({
      quantityMin: 1,
      unitId: null,
      unitRaw: "verre",
      nameText: "lait",
      bestMatchId: catalogId("ingredient", "milk"),
      matchStatus: "matched",
    });

    // 5: French spoon -> tbsp_metric + compound name + optional
    expect(body.items[5]).toMatchObject({
      quantityMin: 2,
      unitId: "tbsp_metric",
      nameText: "huile d'olive",
      optional: true,
      bestMatchId: catalogId("ingredient", "olive_oil"),
      matchStatus: "matched",
    });

    // 6: Qualitative unquantified line
    expect(body.items[6]).toMatchObject({
      quantityMin: null,
      quantityMax: null,
      qtyOrigin: "unspecified",
      nameText: "sel",
      bestMatchId: catalogId("ingredient", "salt"),
      matchStatus: "matched",
    });

    // 7: Completely unknown ingredient
    expect(body.items[7]).toMatchObject({
      quantityMin: 100,
      unitId: "g",
      nameText: "kryptonite",
      bestMatchId: null,
      matchStatus: "unmatched",
      candidates: [],
    });
  });

  it("keeps qualified and partial matches for review and links full compound names", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const response = await app.inject({
      method: "POST",
      url: "/v1/ingredients/match",
      headers: bearer(phone.token),
      payload: {
        language: "fr",
        lines: [
          "20 cl de lait d’amande",
          "2 c. à soupe de beurre de cacahuète",
          "3 noix de cajou",
          "un filet de poulet",
          "2 cloves of garlic",
          "2 (14-ounce) cans of tomatoes",
          "200 g vegan parmesa",
          "milk (or oat milk)",
          "butter (vegan)",
          "1 cup flour, gluten-free",
          "100 g of breast",
          "3 garlic cloves",
        ],
      },
    });
    expect(response.statusCode).toBe(200);
    const items = matchIngredientsResponseSchema.parse(response.json()).items;
    expect(items.slice(0, 6).map((item) => item.bestMatchId)).toEqual(
      ["almond_milk", "peanut_butter", "cashew", "chicken_breast", "garlic", "tomato"].map((key) =>
        catalogId("ingredient", key),
      ),
    );
    for (const item of items.slice(6, 11)) {
      expect(item.bestMatchId, item.rawText).toBeNull();
      expect(item.matchStatus, item.rawText).not.toBe("matched");
    }
    expect(items[11]).toMatchObject({
      bestMatchId: catalogId("ingredient", "garlic"),
      unitId: "clove",
    });
  });

  it("handles whitespace and the full raw-line length without invalid response bodies", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const post = (line: string) =>
      app.inject({
        method: "POST",
        url: "/v1/ingredients/match",
        headers: bearer(phone.token),
        payload: { lines: [line] },
      });
    const empty = await post("    ");
    expect(empty.statusCode).toBe(400);
    expect(errorEnvelopeSchema.parse(empty.json()).code).toBe("VALIDATION");
    const line = `${"x".repeat(199)}🍐${"x".repeat(299)}`;
    const response = await post(line);
    expect(response.statusCode).toBe(200);
    expect(matchIngredientsResponseSchema.parse(response.json()).items[0]).toMatchObject({
      rawText: line,
      nameText: "x".repeat(199),
      matchStatus: "unmatched",
    });
  });

  it("handles English and Finnish batches accurately", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);

    const enRes = await app.inject({
      method: "POST",
      url: "/v1/ingredients/match",
      headers: bearer(phone.token),
      payload: {
        language: "en",
        lines: ["1½ cups flour", "2 x 400g cans of tomatoes", "1 onion, finely diced"],
      },
    });
    expect(enRes.statusCode).toBe(200);
    const enBody = matchIngredientsResponseSchema.parse(enRes.json());
    expect(enBody.items[0]).toMatchObject({
      quantityMin: 1.5,
      unitId: "cup",
      bestMatchId: catalogId("ingredient", "flour"),
      matchStatus: "matched",
    });
    expect(enBody.items[1]).toMatchObject({
      quantityMin: 2,
      unitId: "can",
      packSize: 400,
      packUnitId: "g",
      bestMatchId: catalogId("ingredient", "tomato"),
    });
    expect(enBody.items[2]).toMatchObject({
      quantityMin: 1,
      nameText: "onion",
      note: "finely diced",
      bestMatchId: catalogId("ingredient", "onion"),
    });

    const fiRes = await app.inject({
      method: "POST",
      url: "/v1/ingredients/match",
      headers: bearer(phone.token),
      payload: {
        language: "fi",
        lines: ["puolitoista rkl oliiviöljyä", "2 kpl kananmunia"],
      },
    });
    expect(fiRes.statusCode).toBe(200);
    const fiBody = matchIngredientsResponseSchema.parse(fiRes.json());
    expect(fiBody.items[0]).toMatchObject({
      quantityMin: 1.5,
      unitId: "rkl",
      nameText: "oliiviöljyä",
    });
    expect(fiBody.items[1]).toMatchObject({
      quantityMin: 2,
      unitId: "piece",
      nameText: "kananmunia",
    });
  });
});
