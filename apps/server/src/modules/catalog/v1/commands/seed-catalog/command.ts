import type { Database } from "../../../../../infra/db/port";
import { catalogId, normalizeName } from "../../domain/catalog-id";
import { type CatalogSeed, readCatalogSeed } from "../../seed/seed-files";
import { invalidateCatalog } from "../../shared/catalog-index";
import { type CatalogRows, type CatalogSeedResult, upsertCatalog } from "./db-access";

/** Maps checked seed records to rows, with ids derived from their keys. */
const toCatalogRows = (seed: CatalogSeed): CatalogRows => ({
  catalogVersion: seed.manifest.catalogVersion,
  units: seed.units,
  categories: seed.categories.map((category) => ({
    id: catalogId("category", category.key),
    key: category.key,
    aisleOrder: category.aisleOrder,
  })),
  ingredients: seed.ingredients.map((ingredient) => ({
    id: catalogId("ingredient", ingredient.key),
    key: ingredient.key,
    parentId:
      ingredient.parentKey === undefined ? null : catalogId("ingredient", ingredient.parentKey),
    categoryId: catalogId("category", ingredient.categoryKey),
    defaultUnitId: ingredient.defaultUnitId ?? null,
    aliases: ingredient.aliases.map((alias) => ({ ...alias, nameNorm: normalizeName(alias.name) })),
    conversions: ingredient.conversions,
  })),
});

/** Backs `forkcast catalog seed`. Idempotent: a second run changes nothing. */
export const seedCatalog = async (
  db: Database,
  seed: CatalogSeed = readCatalogSeed(),
): Promise<CatalogSeedResult & { readonly catalogVersion: string }> => {
  const { applied, ...result } = await upsertCatalog(db, toCatalogRows(seed));
  if (applied) invalidateCatalog(db);
  return { ...result, catalogVersion: seed.manifest.catalogVersion };
};

export const seedCatalogIfPending = async (db: Database, seed: CatalogSeed = readCatalogSeed()) => {
  const { applied, ...result } = await upsertCatalog(db, toCatalogRows(seed), true);
  if (!applied) return null;
  invalidateCatalog(db);
  return { ...result, catalogVersion: seed.manifest.catalogVersion };
};
