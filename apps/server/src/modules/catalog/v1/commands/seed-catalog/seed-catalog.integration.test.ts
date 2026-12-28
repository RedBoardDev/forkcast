import { describe, expect, it } from "vitest";
import { integrationDb } from "../../../../../app/integration-support/database";
import { catalogId } from "../../domain/catalog-id";
import { readCatalogSeed } from "../../seed/seed-files";
import { seedCatalog, seedCatalogIfPending } from "./command";

const snapshot = async () => {
  const { prisma } = integrationDb;
  return {
    units: await prisma.unit.findMany({ orderBy: { id: "asc" } }),
    unitAliases: await prisma.unitAlias.findMany({ orderBy: { id: "asc" } }),
    categories: await prisma.ingredientCategory.findMany({ orderBy: { id: "asc" } }),
    ingredients: await prisma.ingredient.findMany({ orderBy: { id: "asc" } }),
    aliases: await prisma.ingredientAlias.findMany({ orderBy: { id: "asc" } }),
    conversions: await prisma.ingredientConversion.findMany({
      orderBy: [{ ingredientId: "asc" }, { unitId: "asc" }],
    }),
    dataMigrations: await prisma.dataMigration.findMany({ orderBy: { id: "asc" } }),
  };
};

describe("catalog seed", () => {
  it("has loaded the seed in global setup, with ids derived from keys", async () => {
    const seed = readCatalogSeed();
    const tomato = await integrationDb.prisma.ingredient.findUniqueOrThrow({
      where: { key: "tomato" },
    });
    expect(tomato.id).toBe(catalogId("ingredient", "tomato"));
    expect(tomato.origin).toBe("seed");
    expect(await integrationDb.prisma.ingredient.count({ where: { origin: "seed" } })).toBe(
      seed.ingredients.length,
    );
    const migration = await integrationDb.prisma.dataMigration.findUniqueOrThrow({
      where: { id: `catalog-seed:${seed.manifest.catalogVersion}` },
    });
    expect(migration.catalogVersion).toBe(seed.manifest.catalogVersion);
  });

  it("changes nothing when it runs again", async () => {
    const before = await snapshot();
    await seedCatalog(integrationDb);
    await seedCatalog(integrationDb);
    expect(await snapshot()).toEqual(before);
  });

  it("skips an applied version, including a newer revision on image rollback", async () => {
    const seed = readCatalogSeed();
    expect(await seedCatalogIfPending(integrationDb)).toBeNull();
    const id = "catalog-seed:9999.12.10";
    await integrationDb.prisma.dataMigration.create({ data: { id, catalogVersion: "9999.12.10" } });
    try {
      expect(
        await seedCatalogIfPending(integrationDb, {
          ...seed,
          manifest: { ...seed.manifest, catalogVersion: "9999.12.9" },
        }),
      ).toBeNull();
    } finally {
      await integrationDb.prisma.dataMigration.deleteMany({
        where: { id: { in: [id, "catalog-seed:9999.12.9"] } },
      });
    }
  });

  it("retains a user-selected primary and the spelling of a colliding user alias", async () => {
    const { prisma } = integrationDb;
    const ingredientId = catalogId("ingredient", "salt");
    const fr = { ingredientId, lang: "fr" };
    const sel = { ...fr, nameNorm: "sel" };
    const fine = { ...fr, nameNorm: "sel fin" };
    try {
      await prisma.ingredientAlias.updateMany({ where: sel, data: { isPrimary: false } });
      await prisma.ingredientAlias.updateMany({
        where: fine,
        data: {
          source: "user",
          isPrimary: true,
          name: "Sel fin",
          kind: "label",
        },
      });
      await seedCatalog(integrationDb);
      expect(
        await prisma.ingredientAlias.findMany({ where: { ...fr, isPrimary: true } }),
      ).toMatchObject([{ source: "user", name: "Sel fin", kind: "label" }]);
    } finally {
      await prisma.ingredientAlias.updateMany({
        where: fine,
        data: {
          source: "seed",
          isPrimary: false,
          name: "sel fin",
          kind: "alias",
        },
      });
      await prisma.ingredientAlias.updateMany({ where: sel, data: { isPrimary: true } });
    }
  });

  it("resolves a new child's existing user-owned parent by key", async () => {
    const { prisma } = integrationDb;
    const seed = readCatalogSeed();
    const parentKey = "test_user_onion";
    const key = "test_seed_child";
    const parent = await prisma.ingredient.create({ data: { key: parentKey, origin: "user" } });
    try {
      await seedCatalog(integrationDb, {
        ...seed,
        ingredients: [
          { key: parentKey, categoryKey: "produce", aliases: [], conversions: [] },
          { key, parentKey, categoryKey: "produce", aliases: [], conversions: [] },
        ],
      });
      expect(await prisma.ingredient.findUniqueOrThrow({ where: { key } })).toMatchObject({
        parentId: parent.id,
      });
      expect(await prisma.ingredient.findUniqueOrThrow({ where: { key: parentKey } })).toEqual(
        parent,
      );
    } finally {
      await prisma.ingredient.deleteMany({ where: { key: { in: [parentKey, key] } } });
    }
  });

  it("never overwrites a locked ingredient", async () => {
    const where = { key: "salt" };
    const original = await integrationDb.prisma.ingredient.findUniqueOrThrow({ where });
    try {
      await integrationDb.prisma.ingredient.update({
        where,
        data: { locked: true, defaultUnitId: "g" },
      });
      const result = await seedCatalog(integrationDb);
      expect(result.protectedKeys).toEqual(["salt"]);
      const after = await integrationDb.prisma.ingredient.findUniqueOrThrow({ where });
      expect(after.defaultUnitId).toBe("g");
    } finally {
      await integrationDb.prisma.ingredient.update({
        where,
        data: { locked: original.locked, defaultUnitId: original.defaultUnitId },
      });
    }
  });
});

it("hands only a superseded seed alias to a more specific child", async () => {
  const { prisma } = integrationDb;
  const ingredientId = catalogId("ingredient", "milk");
  const old = { ingredientId, lang: "en", nameNorm: "whole milk" };
  await prisma.ingredientAlias.create({
    data: { ...old, kind: "alias", source: "seed", name: "whole milk" },
  });
  try {
    await seedCatalog(integrationDb);
    expect(
      await prisma.ingredientAlias.findMany({
        where: { lang: "en", nameNorm: "whole milk" },
        select: { ingredientId: true },
      }),
    ).toEqual([{ ingredientId: catalogId("ingredient", "whole_milk") }]);
  } finally {
    await prisma.ingredientAlias.deleteMany({ where: old });
  }
});
