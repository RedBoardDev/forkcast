import {
  lookupShoppingIngredients,
  matchIngredients,
  rememberIngredient,
} from "@forkcast/core/contracts";
import { describe, expect, it } from "vitest";
import { buildIntegrationApp } from "../../../../../app/integration-support/database";
import { bearer, pairDevice } from "../../../../../app/integration-support/pairing";
import { catalogId } from "../../domain/catalog-id";

describe("personal ingredient names", () => {
  it("authenticates, deduplicates concurrent creation, protects names and recalls an explicit alias", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const headers = bearer(phone.token);
    const post = (name: string, ingredientId: string | null = null) =>
      app.inject({
        method: "POST",
        url: rememberIngredient.path,
        headers,
        payload: { name, lang: "fr", ingredientId },
      });
    expect(
      (
        await app.inject({
          method: "POST",
          url: rememberIngredient.path,
          payload: { name: "Yuzu blanc", lang: "fr", ingredientId: null },
        })
      ).statusCode,
    ).toBe(401);
    const [a, b] = await Promise.all([post("Yuzu blanc"), post("YUZU BLANC")]);
    const food = rememberIngredient.response.parse(a.json());
    expect(rememberIngredient.response.parse(b.json()).id).toBe(food.id);
    expect((await post("lait", food.id)).statusCode).toBe(409);
    expect((await post("lait ou jus", food.id)).statusCode).toBe(400);
    expect((await post("lait sans lactose", catalogId("ingredient", "milk"))).statusCode).toBe(400);
    expect((await post("Perle d’agrumes", food.id)).statusCode).toBe(200);
    const matched = await app.inject({
      method: "POST",
      url: matchIngredients.path,
      headers,
      payload: { language: "fr", lines: ["25 g de perle d'agrumes"] },
    });
    expect(matchIngredients.response.parse(matched.json()).items[0]?.bestMatchId).toBe(food.id);
    const found = await app.inject({
      method: "POST",
      url: lookupShoppingIngredients.path,
      headers,
      payload: { language: "fr", lines: [{ ingredientId: null, name: "perle d'agrumes" }] },
    });
    expect(lookupShoppingIngredients.response.parse(found.json()).items[0]?.id).toBe(food.id);
  });
});
