import { catalogLangSchema } from "@forkcast/core/contracts";
import { buildCatalogIndex, buildUnitAliasLookup, type CatalogIndex } from "@forkcast/core/domain";
import type { Prisma } from "../../../../../infra/db/generated/client";
import type { Database } from "../../../../../infra/db/port";
import { findUnits } from "../../routes/list-units/db-access";
import { loadCatalogIngredients } from "./db-access";

export interface SearchCatalog extends CatalogIndex {
  readonly unverifiedIds: ReadonlySet<string>;
}

const createIndexes = (ingredients: Awaited<ReturnType<typeof loadCatalogIngredients>>) => {
  const indexes = new Map<string | undefined, SearchCatalog>();
  const unverifiedIds = new Set(
    ingredients.filter((i) => i.status !== "active" || i.origin !== "seed").map((i) => i.id),
  );
  return (language?: string) => {
    const lang = catalogLangSchema.safeParse(language?.trim().toLowerCase().split("-")[0]).data;
    const existing = indexes.get(lang);
    if (existing) return existing;
    const index = { ...buildCatalogIndex(ingredients, lang), unverifiedIds };
    indexes.set(lang, index);
    return index;
  };
};

export type CatalogForLanguage = ReturnType<typeof createIndexes>;

// Recipe writes must see changes in their own transaction.
export const readFreshCatalogIndexes = async (tx: Prisma.TransactionClient) =>
  createIndexes(await loadCatalogIngredients(tx));

const prepare = async (db: Database) => {
  const [ingredients, units] = await Promise.all([
    loadCatalogIngredients(db.prisma),
    findUnits(db),
  ]);
  return { index: createIndexes(ingredients), unitLookup: buildUnitAliasLookup(units) };
};
const snapshots = new WeakMap<Database, { expires: number; pending: ReturnType<typeof prepare> }>();
// Invalidation handles local writes. Expiry bounds staleness across API and worker processes.
const lifetimeMs = 30_000;

export const invalidateCatalog = (db: Database) => {
  snapshots.delete(db);
};
export const loadCatalogSnapshot = (db: Database) => {
  const cached = snapshots.get(db);
  if (cached && cached.expires > Date.now()) return cached.pending;
  const pending = prepare(db).catch((error: unknown) => {
    if (snapshots.get(db)?.pending === pending) invalidateCatalog(db);
    throw error;
  });
  snapshots.set(db, { expires: Date.now() + lifetimeMs, pending });
  return pending;
};
