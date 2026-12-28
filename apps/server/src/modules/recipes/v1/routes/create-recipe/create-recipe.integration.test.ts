import { errorEnvelopeSchema, recipeViewSchema } from "@forkcast/core/contracts";
import { describe, expect, it } from "vitest";
import {
  buildIntegrationApp,
  integrationDb,
} from "../../../../../app/integration-support/database";
import { bearer, pairDevice } from "../../../../../app/integration-support/pairing";
import {
  createRecipeVia,
  sampleRecipe,
  toWrite,
} from "../../../../../app/integration-support/recipes";
import { indexRecipe } from "../../../../search/exposed";

describe("POST /v1/recipes", () => {
  it("creates a recipe that GET returns exactly as written", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const input = sampleRecipe();

    const created = await createRecipeVia(app, phone.token, input);
    expect(toWrite(created)).toEqual(input);
    expect(created).toMatchObject({ version: 1, scope: "personal" });

    const read = await app.inject({
      method: "GET",
      url: `/v1/recipes/${created.id}`,
      headers: bearer(phone.token),
    });
    expect(read.statusCode).toBe(200);
    const view = recipeViewSchema.parse(read.json());
    expect(view).toEqual(created);
    expect(view.groups.flatMap((group) => group.lines.map((line) => line.nameText))).toEqual([
      "farine",
      "tomates",
      "basilic",
      "sel",
    ]);

    const revisions = await integrationDb.prisma.recipeRevision.findMany({
      where: { recipeId: created.id },
      orderBy: { version: "asc" },
    });
    expect(revisions).toHaveLength(1);
    expect(revisions[0]).toMatchObject({ version: 1, kind: "create" });
  });

  it("persists exact decimals, pack fields, unitRaw, yieldLabel, sectionTitle, and client-supplied logical keys", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const groupKey = "0193a000-0000-7000-8000-000000000101";
    const lineKey1 = "0193a000-0000-7000-8000-000000000102";
    const lineKey2 = "0193a000-0000-7000-8000-000000000103";
    const stepKey = "0193a000-0000-7000-8000-000000000104";

    const input = sampleRecipe({
      title: "Chili aux tomates",
      yieldLabel: "6 bols généreux",
      groups: [
        {
          key: groupKey,
          title: "Base",
          lines: [
            {
              key: lineKey1,
              rawText: "2 × 400 g boîtes de tomates",
              nameText: "tomates",
              note: null,
              quantityMin: 2,
              quantityMax: null,
              unitId: "can",
              unitRaw: null,
              packSize: 400,
              packUnitId: "g",
              qtyOrigin: "source",
              optional: false,
              ingredientId: null,
              matchStatus: "unmatched",
              matchConfidence: null,
            },
            {
              key: lineKey2,
              rawText: "0.125 à 1.5 verre de bouillon",
              nameText: "bouillon",
              note: null,
              quantityMin: 0.125,
              quantityMax: 1.5,
              unitId: null,
              unitRaw: "verre",
              packSize: null,
              packUnitId: null,
              qtyOrigin: "source",
              optional: false,
              ingredientId: null,
              matchStatus: "unmatched",
              matchConfidence: null,
            },
          ],
        },
      ],
      steps: [
        {
          key: stepKey,
          sectionTitle: "Pour la sauce",
          text: "Laisser mijoter 30 minutes.",
          durationSec: 1800,
        },
      ],
    });

    const created = await createRecipeVia(app, phone.token, input);
    expect(created.yieldLabel).toBe("6 bols généreux");
    expect(created.groups[0]?.key).toBe(groupKey);
    expect(created.groups[0]?.lines[0]).toMatchObject({
      key: lineKey1,
      quantityMin: 2,
      unitId: "can",
      packSize: 400,
      packUnitId: "g",
    });
    expect(created.groups[0]?.lines[1]).toMatchObject({
      key: lineKey2,
      quantityMin: 0.125,
      quantityMax: 1.5,
      unitId: null,
      unitRaw: "verre",
    });
    expect(created.steps[0]).toMatchObject({
      key: stepKey,
      sectionTitle: "Pour la sauce",
    });
  });

  it("rejects duplicate logical keys in the same recipe with 400", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const dupKey = "0193a000-0000-7000-8000-000000000201";
    const recipe = sampleRecipe({
      steps: [
        { key: dupKey, text: "Step 1", durationSec: null },
        { key: dupKey.toUpperCase(), text: "Step 2", durationSec: null },
      ],
    });

    const response = await app.inject({
      method: "POST",
      url: "/v1/recipes",
      headers: bearer(phone.token),
      payload: recipe,
    });
    expect(response.statusCode).toBe(400);
    expect(errorEnvelopeSchema.parse(response.json()).code).toBe("VALIDATION");
    expect(await integrationDb.prisma.recipe.count()).toBe(0);
  });

  it("stores the normalized source URL next to the original", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const created = await createRecipeVia(app, phone.token);
    const row = await integrationDb.prisma.recipe.findUniqueOrThrow({ where: { id: created.id } });
    expect(row.sourceUrlNorm).toBe("https://example.com/tarte");
  });

  it("rejects quantityMax below quantityMin with 400", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const recipe = sampleRecipe();
    const [group] = recipe.groups;
    const [line] = group?.lines ?? [];
    if (group === undefined || line === undefined) throw new Error("sample has a line");
    const invalid = {
      ...recipe,
      groups: [{ ...group, lines: [{ ...line, quantityMin: 5, quantityMax: 2 }] }],
    };

    const response = await app.inject({
      method: "POST",
      url: "/v1/recipes",
      headers: bearer(phone.token),
      payload: invalid,
    });
    expect(response.statusCode).toBe(400);
    expect(errorEnvelopeSchema.parse(response.json()).code).toBe("VALIDATION");
  });

  it("rejects an unknown unit with 400 and writes nothing", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const recipe = sampleRecipe();
    const [group] = recipe.groups;
    const [line] = group?.lines ?? [];
    if (group === undefined || line === undefined) throw new Error("sample has a line");

    const response = await app.inject({
      method: "POST",
      url: "/v1/recipes",
      headers: bearer(phone.token),
      payload: { ...recipe, groups: [{ ...group, lines: [{ ...line, unitId: "furlong" }] }] },
    });
    expect(response.statusCode).toBe(400);
    expect(await integrationDb.prisma.recipe.count()).toBe(0);
  });

  it("rolls back recipe creation, update, and org writes atomically if search indexing fails", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const headers = bearer(phone.token);

    const existing = await createRecipeVia(
      app,
      phone.token,
      sampleRecipe({ title: "Original Title" }),
    );
    await indexRecipe(integrationDb, existing.id);

    const colRes = await app.inject({
      method: "POST",
      url: "/v1/collections",
      headers,
      payload: { name: "Soirée" },
    });
    expect(colRes.statusCode).toBe(201);
    const collectionId = (colRes.json() as { id: string }).id;

    const tagRes = await app.inject({
      method: "POST",
      url: "/v1/tags",
      headers,
      payload: { name: "Express" },
    });
    expect(tagRes.statusCode).toBe(201);
    const tagId = (tagRes.json() as { id: string }).id;

    await integrationDb.prisma.$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION fail_recipe_search_write() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'simulated recipe_search failure';
      END;
      $$ LANGUAGE plpgsql;
    `);
    await integrationDb.prisma.$executeRawUnsafe(`
      CREATE TRIGGER fail_recipe_search_write_trg
      BEFORE INSERT OR UPDATE ON "recipe_search"
      FOR EACH ROW EXECUTE FUNCTION fail_recipe_search_write();
    `);

    try {
      const createRes = await app.inject({
        method: "POST",
        url: "/v1/recipes",
        headers,
        payload: sampleRecipe({ title: "Must Roll Back" }),
      });
      expect(createRes.statusCode).toBe(500);
      expect(await integrationDb.prisma.recipe.count()).toBe(1);
      expect(await integrationDb.prisma.recipeRevision.count()).toBe(1);

      const updateRes = await app.inject({
        method: "PATCH",
        url: `/v1/recipes/${existing.id}`,
        headers,
        payload: {
          ...sampleRecipe({ title: "Updated Must Roll Back" }),
          version: existing.version,
        },
      });
      expect(updateRes.statusCode).toBe(500);
      const afterUpdate = await integrationDb.prisma.recipe.findUniqueOrThrow({
        where: { id: existing.id },
      });
      expect(afterUpdate.title).toBe("Original Title");
      expect(afterUpdate.version).toBe(existing.version);
      expect(
        await integrationDb.prisma.recipeRevision.count({ where: { recipeId: existing.id } }),
      ).toBe(1);

      const colLinkRes = await app.inject({
        method: "PUT",
        url: `/v1/recipes/${existing.id}/collections`,
        headers,
        payload: { collectionIds: [collectionId] },
      });
      expect(colLinkRes.statusCode).toBe(500);
      expect(
        await integrationDb.prisma.collectionRecipe.count({ where: { recipeId: existing.id } }),
      ).toBe(0);

      const tagLinkRes = await app.inject({
        method: "PUT",
        url: `/v1/recipes/${existing.id}/tags`,
        headers,
        payload: { tagIds: [tagId] },
      });
      expect(tagLinkRes.statusCode).toBe(500);
      expect(await integrationDb.prisma.recipeTag.count({ where: { recipeId: existing.id } })).toBe(
        0,
      );
    } finally {
      await integrationDb.prisma.$executeRawUnsafe(
        `DROP TRIGGER IF EXISTS fail_recipe_search_write_trg ON "recipe_search"`,
      );
      await integrationDb.prisma.$executeRawUnsafe(
        `DROP FUNCTION IF EXISTS fail_recipe_search_write()`,
      );
    }

    const delRes = await app.inject({
      method: "DELETE",
      url: `/v1/recipes/${existing.id}`,
      headers,
    });
    expect(delRes.statusCode).toBe(204);
    const searchRows = await integrationDb.prisma.$queryRawUnsafe<{ count: number }[]>(
      `SELECT count(*)::int AS count FROM "recipe_search" WHERE "recipe_id" = $1::uuid`,
      existing.id,
    );
    expect(searchRows[0]?.count).toBe(0);
  });
});

describe("recipe and unit routes without a token", () => {
  it("answer 401 on every route", async () => {
    const app = await buildIntegrationApp();
    const id = "0193a000-0000-7000-8000-000000000000";
    const calls = [
      { method: "GET", url: "/v1/recipes" },
      { method: "GET", url: `/v1/recipes/${id}` },
      { method: "POST", url: "/v1/recipes", payload: sampleRecipe() },
      { method: "PATCH", url: `/v1/recipes/${id}`, payload: { ...sampleRecipe(), version: 1 } },
      { method: "DELETE", url: `/v1/recipes/${id}` },
      { method: "GET", url: "/v1/units" },
    ] as const;
    for (const call of calls) {
      const response = await app.inject(call);
      expect(response.statusCode, `${call.method} ${call.url}`).toBe(401);
      expect(errorEnvelopeSchema.parse(response.json()).code).toBe("UNAUTHENTICATED");
    }
  });
});
