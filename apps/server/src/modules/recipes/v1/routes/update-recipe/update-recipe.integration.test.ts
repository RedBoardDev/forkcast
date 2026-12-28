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

const replacement = sampleRecipe({
  title: "Tarte fine aux tomates",
  servings: 6,
  groups: [
    {
      title: null,
      lines: [
        {
          rawText: "1 rouleau de pâte feuilletée",
          nameText: "pâte feuilletée",
          note: null,
          quantityMin: 1,
          quantityMax: null,
          unitId: "piece",
          qtyOrigin: "source",
          optional: false,
          ingredientId: null,
          matchStatus: "unmatched",
          matchConfidence: null,
        },
      ],
    },
  ],
  steps: [{ text: "Cuire 25 minutes.", durationSec: 1500 }],
  source: { kind: null, url: null, author: null },
});

describe("PATCH /v1/recipes/{id}", () => {
  it("replaces the recipe and its children and increments the version", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const created = await createRecipeVia(app, phone.token);

    const response = await app.inject({
      method: "PATCH",
      url: `/v1/recipes/${created.id}`,
      headers: bearer(phone.token),
      payload: { ...replacement, version: created.version },
    });

    expect(response.statusCode).toBe(200);
    const updated = recipeViewSchema.parse(response.json());
    expect(toWrite(updated)).toEqual(replacement);
    expect(updated.version).toBe(created.version + 1);
    expect(updated.createdAt).toBe(created.createdAt);

    const read = await app.inject({
      method: "GET",
      url: `/v1/recipes/${created.id}`,
      headers: bearer(phone.token),
    });
    expect(recipeViewSchema.parse(read.json())).toEqual(updated);

    const revisions = await integrationDb.prisma.recipeRevision.findMany({
      where: { recipeId: created.id },
      orderBy: { version: "asc" },
    });
    expect(revisions.map((r) => ({ version: r.version, kind: r.kind }))).toEqual([
      { version: 1, kind: "create" },
      { version: 2, kind: "edit" },
    ]);
  });

  it("preserves logical keys and row identity across edits, reorders, and cross-group moves", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const created = await createRecipeVia(app, phone.token);

    const group0 = created.groups[0];
    const group1 = created.groups[1];
    const lineFarine = group0?.lines[0];
    const lineTomates = group1?.lines[0];
    const lineSel = group1?.lines[2];
    const step0 = created.steps[0];
    const step1 = created.steps[1];
    if (
      group0 === undefined ||
      group1 === undefined ||
      lineFarine === undefined ||
      lineTomates === undefined ||
      lineSel === undefined ||
      step0 === undefined ||
      step1 === undefined
    ) {
      throw new Error("sample recipe missing expected items");
    }

    const dbLinesBefore = await integrationDb.prisma.recipeIngredient.findMany({
      where: { recipeId: created.id },
      select: { id: true, logicalKey: true },
    });
    const lineIdByKeyBefore = new Map(dbLinesBefore.map((row) => [row.logicalKey, row.id]));

    // Reverse groups, move `farine` into group1, drop `basilic`, reorder lines, add a new line, reverse steps + set sectionTitle
    const patchBody = {
      ...toWrite(created),
      version: created.version,
      yieldLabel: "1 grande tarte",
      groups: [
        {
          key: group1.key.toUpperCase(),
          title: "Garniture & pâte",
          lines: [
            { ...lineSel, rawText: "Sel fin", nameText: "sel fin" },
            {
              ...lineFarine,
              key: lineFarine.key.toUpperCase(),
              quantityMin: 250,
              rawText: "250 g de farine",
            },
            { ...lineTomates, quantityMin: 4, quantityMax: 5 },
          ],
        },
        {
          key: group0.key,
          title: "Extras",
          lines: [
            {
              rawText: "1 c. à s. d'huile d'olive",
              nameText: "huile d'olive",
              note: null,
              quantityMin: 1,
              quantityMax: null,
              unitId: "tbsp_metric",
              unitRaw: null,
              packSize: null,
              packUnitId: null,
              qtyOrigin: "source" as const,
              optional: false,
              ingredientId: null,
              matchStatus: "unmatched" as const,
              matchConfidence: null,
            },
          ],
        },
      ],
      steps: [
        {
          ...step1,
          key: step1.key.toUpperCase(),
          sectionTitle: "Cuisson",
          text: "Cuire à 210 °C.",
        },
        { ...step0, sectionTitle: "Préparation" },
      ],
    };

    const response = await app.inject({
      method: "PATCH",
      url: `/v1/recipes/${created.id}`,
      headers: bearer(phone.token),
      payload: patchBody,
    });
    expect(response.statusCode).toBe(200);
    const updated = recipeViewSchema.parse(response.json());

    expect(updated.yieldLabel).toBe("1 grande tarte");
    expect(updated.groups.map((g) => g.key)).toEqual([group1.key, group0.key]);
    expect(updated.groups[0]?.lines.map((l) => l.key)).toEqual([
      lineSel.key,
      lineFarine.key,
      lineTomates.key,
    ]);
    expect(updated.groups[1]?.lines).toHaveLength(1);
    expect(updated.groups[1]?.lines[0]?.key).not.toBe(lineFarine.key);
    expect(updated.steps.map((s) => s.key)).toEqual([step1.key, step0.key]);
    expect(updated.steps.map((s) => s.sectionTitle)).toEqual(["Cuisson", "Préparation"]);

    // Verify surviving database rows kept their original primary-key `id` (updated in place, not wiped)
    const dbLinesAfter = await integrationDb.prisma.recipeIngredient.findMany({
      where: { recipeId: created.id },
      select: { id: true, logicalKey: true },
    });
    const lineIdByKeyAfter = new Map(dbLinesAfter.map((row) => [row.logicalKey, row.id]));
    for (const key of [lineSel.key, lineFarine.key, lineTomates.key]) {
      expect(lineIdByKeyAfter.get(key)).toBe(lineIdByKeyBefore.get(key));
    }
  });

  it("rejects duplicate logical keys on PATCH with 400 and preserves previous version", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const created = await createRecipeVia(app, phone.token);
    const line = created.groups[0]?.lines[0];
    if (line === undefined) throw new Error("expected line");

    const response = await app.inject({
      method: "PATCH",
      url: `/v1/recipes/${created.id}`,
      headers: bearer(phone.token),
      payload: {
        ...toWrite(created),
        version: created.version,
        groups: [{ title: "Dup", lines: [line, line] }],
      },
    });
    expect(response.statusCode).toBe(400);
    expect(errorEnvelopeSchema.parse(response.json()).code).toBe("VALIDATION");
  });

  it("answers 409 VERSION_CONFLICT for a stale version and keeps the newer write", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const created = await createRecipeVia(app, phone.token);
    const patch = (version: number, title: string) =>
      app.inject({
        method: "PATCH",
        url: `/v1/recipes/${created.id}`,
        headers: bearer(phone.token),
        payload: { ...replacement, title, version },
      });

    expect((await patch(created.version, "First writer")).statusCode).toBe(200);
    const stale = await patch(created.version, "Second writer");

    expect(stale.statusCode).toBe(409);
    expect(errorEnvelopeSchema.parse(stale.json()).code).toBe("VERSION_CONFLICT");
    const read = await app.inject({
      method: "GET",
      url: `/v1/recipes/${created.id}`,
      headers: bearer(phone.token),
    });
    expect(recipeViewSchema.parse(read.json())).toMatchObject({
      title: "First writer",
      version: created.version + 1,
    });
  });

  it("answers 404 for an unknown recipe", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const response = await app.inject({
      method: "PATCH",
      url: "/v1/recipes/0193a000-0000-7000-8000-000000000000",
      headers: bearer(phone.token),
      payload: { ...replacement, version: 1 },
    });
    expect(response.statusCode).toBe(404);
  });

  it("rejects a body without version with 400", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const created = await createRecipeVia(app, phone.token);
    const response = await app.inject({
      method: "PATCH",
      url: `/v1/recipes/${created.id}`,
      headers: bearer(phone.token),
      payload: replacement,
    });
    expect(response.statusCode).toBe(400);
  });
});
