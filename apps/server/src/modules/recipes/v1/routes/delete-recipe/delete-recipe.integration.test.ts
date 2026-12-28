import { pageSchema, recipeSummarySchema } from "@forkcast/core/contracts";
import { describe, expect, it } from "vitest";
import {
  buildIntegrationApp,
  integrationDb,
} from "../../../../../app/integration-support/database";
import { bearer, pairDevice } from "../../../../../app/integration-support/pairing";
import { createRecipeVia, sampleRecipe } from "../../../../../app/integration-support/recipes";

describe("DELETE /v1/recipes/{id}", () => {
  it("moves the recipe to the trash: gone from the list, 404 on GET and on a second DELETE", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const headers = bearer(phone.token);
    const kept = await createRecipeVia(app, phone.token, sampleRecipe({ title: "Kept" }));
    const trashed = await createRecipeVia(app, phone.token, sampleRecipe({ title: "Trashed" }));

    const response = await app.inject({
      method: "DELETE",
      url: `/v1/recipes/${trashed.id}`,
      headers,
    });
    expect(response.statusCode).toBe(204);

    const list = pageSchema(recipeSummarySchema).parse(
      (await app.inject({ method: "GET", url: "/v1/recipes", headers })).json(),
    );
    expect(list.items.map((recipe) => recipe.id)).toEqual([kept.id]);

    const read = await app.inject({ method: "GET", url: `/v1/recipes/${trashed.id}`, headers });
    expect(read.statusCode).toBe(404);
    const again = await app.inject({ method: "DELETE", url: `/v1/recipes/${trashed.id}`, headers });
    expect(again.statusCode).toBe(404);

    const row = await integrationDb.prisma.recipe.findUniqueOrThrow({ where: { id: trashed.id } });
    expect(row.deletedAt).not.toBeNull();
  });
});
