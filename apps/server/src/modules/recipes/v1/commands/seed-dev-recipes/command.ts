import type { Database } from "../../../../../infra/db/port";
import { catalogId } from "../../../../catalog/exposed";
import { reindexAllRecipes } from "../../../../search/exposed";
import { insertRecipe } from "../../routes/create-recipe/db-access";
import { findExistingRecipeIds } from "./db-access";
import { type DevRecipeRecord, readDevRecipes, toRecipeWrite } from "./dev-recipe-file";

const LOCAL_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/**
 * Dev data must never reach a real library. Allowed: a database named `*_dev` or `*_test`,
 * or `forkcast` on a loopback host (the compose dev default).
 */
export const assertDevDatabase = (databaseUrl: string): void => {
  const url = new URL(databaseUrl);
  const name = decodeURIComponent(url.pathname.replace(/^\//, ""));
  const allowed =
    name.endsWith("_dev") ||
    name.endsWith("_test") ||
    (name === "forkcast" && LOCAL_HOSTS.has(url.hostname));
  if (!allowed) {
    throw new Error(
      `Refusing to load dev recipes into database "${name}" on ${url.hostname}: ` +
        "use a database named *_dev or *_test, or forkcast on localhost",
    );
  }
};

export interface DevSeedResult {
  readonly inserted: number;
  readonly skipped: number;
}

const seedDevLibraryExtras = async (db: Database): Promise<void> => {
  const collectionSpecs = [
    {
      name: "Semaine express",
      nameNorm: "semaine express",
      emoji: "⚡",
      keys: ["quick_chicken_zucchini", "saumon_papillote", "salade_nicoise", "lohikeitto"],
    },
    {
      name: "Classiques",
      nameNorm: "classiques",
      emoji: "🍝",
      keys: ["quiche_lorraine", "ratatouille", "gratin_dauphinois", "soupe_poireaux"],
    },
    {
      name: "Desserts",
      nameNorm: "desserts",
      emoji: "🍰",
      keys: ["mousse_chocolat", "gateau_yaourt", "crepes"],
    },
    {
      name: "Végé & réconfort",
      nameNorm: "vege & reconfort",
      emoji: "🍲",
      keys: ["dal_lentilles", "ratatouille", "soupe_poireaux"],
    },
  ] as const;

  const existingIds = new Set(
    (await db.prisma.recipe.findMany({ select: { id: true } })).map((row) => row.id),
  );
  const idIfPresent = (key: string): string | null => {
    const id = catalogId("dev_recipe", key);
    return existingIds.has(id) ? id : null;
  };

  for (const spec of collectionSpecs) {
    const col = await db.prisma.collection.upsert({
      where: { nameNorm: spec.nameNorm },
      create: { name: spec.name, nameNorm: spec.nameNorm, emoji: spec.emoji },
      update: {},
      select: { id: true },
    });
    const recipeIds = spec.keys.map(idIfPresent).filter((id): id is string => id !== null);
    if (recipeIds.length > 0) {
      await db.prisma.collectionRecipe.createMany({
        data: recipeIds.map((recipeId) => ({ collectionId: col.id, recipeId })),
        skipDuplicates: true,
      });
    }
  }

  const seasonLinks: readonly { readonly season: string; readonly keys: readonly string[] }[] = [
    { season: "summer", keys: ["ratatouille", "salade_nicoise", "quick_chicken_zucchini"] },
    {
      season: "winter",
      keys: ["gratin_dauphinois", "soupe_poireaux", "dal_lentilles", "lohikeitto"],
    },
  ];
  for (const { season, keys } of seasonLinks) {
    const tag = await db.prisma.tag.findUnique({
      where: { kind_nameNorm: { kind: "season", nameNorm: season } },
      select: { id: true },
    });
    if (tag === null) continue;
    const recipeIds = keys.map(idIfPresent).filter((id): id is string => id !== null);
    if (recipeIds.length > 0) {
      await db.prisma.recipeTag.createMany({
        data: recipeIds.map((recipeId) => ({ recipeId, tagId: tag.id })),
        skipDuplicates: true,
      });
    }
  }

  const flags: readonly {
    readonly key: string;
    readonly isFavorite?: boolean;
    readonly toCook?: boolean;
    readonly rating?: number;
  }[] = [
    { key: "ratatouille", isFavorite: true, rating: 5 },
    { key: "dal_lentilles", isFavorite: true, rating: 5 },
    { key: "lohikeitto", isFavorite: true, rating: 5 },
    { key: "quick_chicken_zucchini", toCook: true, rating: 4 },
    { key: "saumon_papillote", toCook: true, rating: 4 },
    { key: "mousse_chocolat", isFavorite: true, rating: 5 },
    { key: "quiche_lorraine", toCook: true, rating: 4 },
  ];

  for (const entry of flags) {
    const id = idIfPresent(entry.key);
    if (id === null) continue;
    await db.prisma.recipe.updateMany({
      where: { id, rating: null },
      data: {
        ...(entry.isFavorite === undefined ? {} : { isFavorite: entry.isFavorite }),
        ...(entry.toCook === undefined ? {} : { toCook: entry.toCook }),
        ...(entry.rating === undefined ? {} : { rating: entry.rating }),
      },
    });
  }
};

/** Backs `forkcast dev seed`. Needs the catalog seeded first; skips recipes already loaded. */
export const seedDevRecipes = async (
  db: Database,
  databaseUrl: string,
  records: readonly DevRecipeRecord[] = readDevRecipes(),
): Promise<DevSeedResult> => {
  assertDevDatabase(databaseUrl);
  const withIds = records.map((record) => ({ id: catalogId("dev_recipe", record.key), record }));
  const existing = await findExistingRecipeIds(
    db,
    withIds.map(({ id }) => id),
  );
  let inserted = 0;
  for (const { id, record } of withIds) {
    if (existing.has(id)) continue;
    await insertRecipe(db, { id, recipe: toRecipeWrite(record) });
    inserted++;
  }
  await seedDevLibraryExtras(db);
  await reindexAllRecipes(db);
  return { inserted, skipped: records.length - inserted };
};
