import type { Database } from "../../../../../infra/db/port";

interface UnitRow {
  readonly id: string;
  readonly dimension: string;
  readonly toBase: number;
  readonly system: string | null;
  readonly aliases: readonly {
    lang: string;
    text: string;
    isDisplay: boolean;
    isAbbrev: boolean;
  }[];
}

interface CategoryRow {
  readonly id: string;
  readonly key: string;
  readonly aisleOrder: number;
}

interface IngredientRow {
  readonly id: string;
  readonly key: string;
  readonly parentId: string | null;
  readonly categoryId: string;
  readonly defaultUnitId: string | null;
  readonly aliases: readonly {
    lang: string;
    name: string;
    nameNorm: string;
    kind: string;
    isPrimary: boolean;
  }[];
  readonly conversions: readonly {
    unitId: string;
    gramsPerUnit: number;
    source: string;
    confidence: number;
  }[];
}

export interface CatalogRows {
  readonly catalogVersion: string;
  readonly units: readonly UnitRow[];
  readonly categories: readonly CategoryRow[];
  readonly ingredients: readonly IngredientRow[];
}

export interface CatalogSeedResult {
  readonly units: number;
  readonly categories: number;
  readonly ingredients: number;
  /** Keys left alone because the row is `locked` or `origin = user`. */
  readonly protectedKeys: readonly string[];
}

/**
 * Upserts the whole catalog by key in one transaction and records the catalog version.
 * Never overwrites a `locked` or `origin = user` ingredient, a user alias or a user conversion.
 */
export const upsertCatalog = (db: Database, rows: CatalogRows, ifPending = false) =>
  db.prisma.$transaction(
    async (tx): Promise<CatalogSeedResult & { applied: boolean }> => {
      // Serialize the version check with catalog writes across concurrent migrators.
      await tx.$executeRaw`LOCK TABLE "data_migration" IN SHARE ROW EXCLUSIVE MODE`;
      if (ifPending) {
        const versions = await tx.dataMigration.findMany({
          where: { id: { startsWith: "catalog-seed:" }, catalogVersion: { not: null } },
          select: { catalogVersion: true },
        });
        if (
          versions.some(
            ({ catalogVersion }) =>
              catalogVersion !== null &&
              catalogVersion.localeCompare(rows.catalogVersion, "en", { numeric: true }) >= 0,
          )
        ) {
          return { applied: false, units: 0, categories: 0, ingredients: 0, protectedKeys: [] };
        }
      }
      for (const { aliases, ...unit } of rows.units) {
        await tx.unit.upsert({ where: { id: unit.id }, create: unit, update: unit });
        for (const alias of aliases) {
          const key = { unitId: unit.id, lang: alias.lang, text: alias.text };
          await tx.unitAlias.upsert({
            where: { unitId_lang_text: key },
            create: { ...key, isDisplay: alias.isDisplay, isAbbrev: alias.isAbbrev },
            update: { isDisplay: alias.isDisplay, isAbbrev: alias.isAbbrev },
          });
        }
      }
      // Remove historical built-in FR aliases from US spoon rows so upgraded DBs parse FR spoons as metric.
      await tx.unitAlias.deleteMany({
        where: {
          OR: [
            {
              unitId: "tbsp",
              lang: "fr",
              text: { in: ["càs", "c. à s.", "cs", "cuillère à soupe", "cuillerée à soupe"] },
            },
            {
              unitId: "tsp",
              lang: "fr",
              text: { in: ["càc", "c. à c.", "cc", "cuillère à café", "cuillerée à café"] },
            },
          ],
        },
      });
      const categoryIds = new Map<string, string>();
      for (const category of rows.categories) {
        const saved = await tx.ingredientCategory.upsert({
          where: { key: category.key },
          create: category,
          update: { aisleOrder: category.aisleOrder },
          select: { id: true },
        });
        categoryIds.set(category.id, saved.id);
      }

      const existing = await tx.ingredient.findMany({
        where: { key: { in: rows.ingredients.map((ingredient) => ingredient.key) } },
        select: {
          id: true,
          key: true,
          locked: true,
          origin: true,
          aliases: {
            select: { id: true, lang: true, nameNorm: true, isPrimary: true, source: true },
          },
          conversions: { where: { source: "user" }, select: { unitId: true } },
        },
      });
      const byKey = new Map(existing.map((row) => [row.key, row]));
      const protectedKeys = existing
        .filter((row) => row.locked || row.origin === "user")
        .map((row) => row.key);
      const writable = rows.ingredients.filter(
        (ingredient) => !protectedKeys.includes(ingredient.key),
      );

      // A user-created ingredient may predate a seed key and have a different UUID.
      const ingredientIds = new Map(
        rows.ingredients.map((row) => [row.id, byKey.get(row.key)?.id ?? row.id]),
      );
      for (const ingredient of writable) {
        const fields = {
          categoryId: categoryIds.get(ingredient.categoryId) ?? ingredient.categoryId,
          defaultUnitId: ingredient.defaultUnitId,
        };
        await tx.ingredient.upsert({
          where: { key: ingredient.key },
          create: { id: ingredient.id, key: ingredient.key, origin: "seed", ...fields },
          update: fields,
        });
      }
      // A more specific child can take over a former seed synonym (e.g. whole milk).
      const specialized = new Map<string, Set<string>>();
      for (const row of writable) {
        if (!row.parentId) continue;
        const names = specialized.get(row.parentId) ?? new Set<string>();
        for (const a of row.aliases) names.add(`${a.lang}:${a.nameNorm}`);
        specialized.set(row.parentId, names);
      }
      for (const ingredient of writable) {
        const previous = byKey.get(ingredient.key);
        const ingredientId = previous?.id ?? ingredient.id;
        const parentId = ingredient.parentId;
        await tx.ingredient.update({
          where: { key: ingredient.key },
          data: { parentId: parentId === null ? null : (ingredientIds.get(parentId) ?? parentId) },
        });

        const aliases = previous?.aliases ?? [];
        const childNames = specialized.get(ingredient.id);
        if (childNames) {
          const moved = aliases.filter(
            (a) =>
              a.source === "seed" &&
              !a.isPrimary &&
              childNames.has(`${a.lang}:${a.nameNorm}`) &&
              !ingredient.aliases.some(
                (next) => next.lang === a.lang && next.nameNorm === a.nameNorm,
              ),
          );
          if (moved.length)
            await tx.ingredientAlias.deleteMany({
              where: { id: { in: moved.map((a) => a.id) }, source: "seed", isPrimary: false },
            });
        }
        const userAliases = aliases.filter((alias) => alias.source === "user");
        const userNames = new Set(userAliases.map((alias) => `${alias.lang}:${alias.nameNorm}`));
        const primaryByLang = new Map<string, string>();
        for (const primary of ingredient.aliases.filter((alias) => alias.isPrimary)) {
          const old = aliases.find((alias) => alias.lang === primary.lang && alias.isPrimary);
          if (old?.source === "user" || userNames.has(`${primary.lang}:${primary.nameNorm}`)) {
            if (old !== undefined) primaryByLang.set(primary.lang, old.nameNorm);
            continue;
          }
          // Demote before inserting a replacement to respect the partial unique index.
          if (old !== undefined && old.nameNorm !== primary.nameNorm) {
            await tx.ingredientAlias.update({ where: { id: old.id }, data: { isPrimary: false } });
          }
          primaryByLang.set(primary.lang, primary.nameNorm);
        }
        for (const alias of ingredient.aliases) {
          if (userNames.has(`${alias.lang}:${alias.nameNorm}`)) continue;
          const key = { ingredientId, lang: alias.lang, nameNorm: alias.nameNorm };
          const fields = {
            name: alias.name,
            kind: alias.kind,
            isPrimary: primaryByLang.get(alias.lang) === alias.nameNorm,
          };
          await tx.ingredientAlias.upsert({
            where: { ingredientId_lang_nameNorm: key },
            create: { ...key, ...fields, source: "seed" },
            update: fields,
          });
        }
        const userUnits = new Set(previous?.conversions.map((conversion) => conversion.unitId));
        for (const conversion of ingredient.conversions) {
          if (userUnits.has(conversion.unitId)) continue;
          const key = { ingredientId, unitId: conversion.unitId };
          const fields = {
            gramsPerUnit: conversion.gramsPerUnit,
            source: conversion.source,
            confidence: conversion.confidence,
          };
          await tx.ingredientConversion.upsert({
            where: { ingredientId_unitId: key },
            create: { ...key, ...fields },
            update: fields,
          });
        }
      }

      await tx.dataMigration.upsert({
        where: { id: `catalog-seed:${rows.catalogVersion}` },
        create: { id: `catalog-seed:${rows.catalogVersion}`, catalogVersion: rows.catalogVersion },
        update: {},
      });
      return {
        applied: true,
        units: rows.units.length,
        categories: rows.categories.length,
        ingredients: writable.length,
        protectedKeys,
      };
    },
    { timeout: 120_000 },
  );
