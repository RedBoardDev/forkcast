import {
  type CatalogIndex,
  deriveRecipeSearchSignals,
  normalizeSearchText,
} from "@forkcast/core/domain";
import type { Prisma } from "../../../../infra/db/generated/client";
import type { Database } from "../../../../infra/db/port";
import {
  type CatalogForLanguage,
  invalidateCatalog,
  loadCatalogSnapshot,
  readFreshCatalogIndexes,
} from "../../../catalog/exposed";
import { indexIngredients } from "./index-ingredients";

const ftsConfigForLang = (language: string): "fts_fr" | "fts_en" | "fts_fi" | "fts_simple" => {
  const prefix = language.toLowerCase().split("-")[0];
  if (prefix === "fr") return "fts_fr";
  if (prefix === "en") return "fts_en";
  if (prefix === "fi") return "fts_fi";
  return "fts_simple";
};

export const loadSearchCatalog = async (
  db: Database,
  preferredLang = "fr",
): Promise<CatalogIndex> => (await loadCatalogSnapshot(db)).index(preferredLang);

export const indexRecipeInTx = async (
  tx: Prisma.TransactionClient,
  recipeId: string,
  providedCatalog?: CatalogForLanguage,
): Promise<void> => {
  // Serialize full rebuilds with collection-only index refreshes before reading the names.
  await tx.$queryRaw`SELECT recipe_id FROM recipe_search WHERE recipe_id = ${recipeId}::uuid FOR UPDATE`;
  const recipe = await tx.recipe.findFirst({
    where: { id: recipeId, deletedAt: null },
    include: {
      lines: { orderBy: { position: "asc" } },
      steps: { orderBy: { position: "asc" } },
      tags: { include: { tag: { select: { name: true } } } },
      collections: { include: { collection: { select: { name: true } } } },
    },
  });
  if (recipe === null) return;

  const catalogFor = providedCatalog ?? (await readFreshCatalogIndexes(tx));
  const titleNorm = normalizeSearchText(recipe.title);
  const {
    terms,
    directIngIds,
    directKeys,
    expandedIngIds,
    expandedKeys,
    titleIngIds,
    primaryIngIds,
    unresolvedIngredientCount,
  } = indexIngredients(recipe.lines, titleNorm, catalogFor(recipe.language));
  const tagNames = recipe.tags.map((t) => t.tag.name);
  const collectionNames = recipe.collections.map((c) => c.collection.name);
  if (recipe.cuisine !== null) terms.add(recipe.cuisine);
  for (const tag of tagNames) terms.add(tag);

  const signals = deriveRecipeSearchSignals({
    title: recipe.title,
    description: recipe.description,
    cookMin: recipe.cookMin,
    totalMin: recipe.totalMin,
    ingredientCount: recipe.lines.length,
    unresolvedIngredientCount,
    tags: tagNames,
    directKeys,
    expandedKeys,
  });

  const fieldA = recipe.title;
  const fieldB = [...terms].join(" ");
  const fieldC = [recipe.description ?? "", ...recipe.steps.map((s) => s.text)].join(" ");
  const fieldD = [recipe.sourceAuthor ?? "", ...collectionNames].join(" ");
  const cfg = ftsConfigForLang(recipe.language);
  const langShort = recipe.language.toLowerCase().split("-")[0] ?? "fr";
  const titleWords = [...new Set(titleNorm.match(/[a-z0-9]{4,40}/g) ?? [])];
  const trgmText = normalizeSearchText(`${fieldA} ${fieldB}`);

  await tx.$executeRawUnsafe(
    `INSERT INTO "recipe_search" (
       "recipe_id", "language", "fts_config", "title_norm", "title_words", "search_trgm_text",
       "total_min", "ingredient_ids", "direct_ingredient_ids", "title_ingredient_ids", "primary_ingredient_ids",
       "is_vegetarian", "is_vegan", "is_dairy_free", "is_gluten_free",
       "course_tags", "season_tags", "vibe_tags",
       "score_comfort", "score_spicy", "score_light", "score_fresh", "score_budget", "score_warm", "score_creamy",
       "tsv_lang", "tsv_simple", "updated_at"
     ) VALUES (
       $1::uuid, $2, $3, $4, $5::text[], $6,
       $7, $8::uuid[], $9::uuid[], $10::uuid[], $11::uuid[],
       $12, $13, $14, $15,
       $16::text[], $17::text[], $18::text[],
       $19, $20, $21, $22, $23, $24, $25,
       setweight(to_tsvector($30::regconfig, $26), 'A') ||
       setweight(to_tsvector($30::regconfig, $27), 'B') ||
       setweight(to_tsvector($30::regconfig, $28), 'C') ||
       setweight(to_tsvector($30::regconfig, $29), 'D'),
       setweight(to_tsvector('fts_simple', $26), 'A') ||
       setweight(to_tsvector('fts_simple', $27), 'B') ||
       setweight(to_tsvector('fts_simple', $28), 'C') ||
       setweight(to_tsvector('fts_simple', $29), 'D'),
       CURRENT_TIMESTAMP
     )
     ON CONFLICT ("recipe_id") DO UPDATE SET
       "language" = EXCLUDED."language",
       "fts_config" = EXCLUDED."fts_config",
       "title_norm" = EXCLUDED."title_norm",
       "title_words" = EXCLUDED."title_words",
       "search_trgm_text" = EXCLUDED."search_trgm_text",
       "total_min" = EXCLUDED."total_min",
       "ingredient_ids" = EXCLUDED."ingredient_ids",
       "direct_ingredient_ids" = EXCLUDED."direct_ingredient_ids",
       "title_ingredient_ids" = EXCLUDED."title_ingredient_ids",
       "primary_ingredient_ids" = EXCLUDED."primary_ingredient_ids",
       "is_vegetarian" = EXCLUDED."is_vegetarian",
       "is_vegan" = EXCLUDED."is_vegan",
       "is_dairy_free" = EXCLUDED."is_dairy_free",
       "is_gluten_free" = EXCLUDED."is_gluten_free",
       "course_tags" = EXCLUDED."course_tags",
       "season_tags" = EXCLUDED."season_tags",
       "vibe_tags" = EXCLUDED."vibe_tags",
       "score_comfort" = EXCLUDED."score_comfort",
       "score_spicy" = EXCLUDED."score_spicy",
       "score_light" = EXCLUDED."score_light",
       "score_fresh" = EXCLUDED."score_fresh",
       "score_budget" = EXCLUDED."score_budget",
       "score_warm" = EXCLUDED."score_warm",
       "score_creamy" = EXCLUDED."score_creamy",
       "tsv_lang" = EXCLUDED."tsv_lang",
       "tsv_simple" = EXCLUDED."tsv_simple",
       "updated_at" = CURRENT_TIMESTAMP`,
    recipeId,
    langShort,
    cfg,
    titleNorm,
    titleWords,
    trgmText,
    recipe.totalMin,
    [...expandedIngIds],
    [...directIngIds],
    [...titleIngIds],
    [...primaryIngIds],
    signals.isVegetarian,
    signals.isVegan,
    signals.isDairyFree,
    signals.isGlutenFree,
    [...signals.courseTags],
    [...signals.seasonTags],
    [...signals.vibeTags],
    signals.vibeScores.comfort,
    signals.vibeScores.spicy,
    signals.vibeScores.light,
    signals.vibeScores.fresh,
    signals.vibeScores.budget,
    signals.vibeScores.warm,
    signals.vibeScores.creamy,
    fieldA,
    fieldB,
    fieldC,
    fieldD,
    cfg,
  );
};

export const indexRecipe = (
  db: Database,
  recipeId: string,
  providedCatalog?: CatalogForLanguage,
): Promise<void> =>
  db.prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM recipe WHERE id = ${recipeId}::uuid FOR NO KEY UPDATE`;
    await indexRecipeInTx(tx, recipeId, providedCatalog);
  });

export const removeRecipeFromSearchInTx = async (
  tx: Prisma.TransactionClient,
  recipeId: string,
): Promise<void> => {
  await tx.$executeRawUnsafe(`DELETE FROM "recipe_search" WHERE "recipe_id" = $1::uuid`, recipeId);
};

const refreshIngredientIdf = async (db: Database): Promise<void> => {
  await db.prisma.$executeRawUnsafe(`
    WITH stats AS (
      SELECT count(*)::float8 AS total_docs FROM "recipe_search"
    ),
    df AS (
      SELECT ing_id, count(*)::float8 AS doc_freq
      FROM "recipe_search", unnest("ingredient_ids") AS ing_id
      GROUP BY ing_id
    )
    UPDATE "ingredient" i
    SET "idf" = ln((stats.total_docs + 1.0) / (COALESCE(df.doc_freq, 0.0) + 1.0)) + 1.0
    FROM "ingredient" target
    CROSS JOIN stats
    LEFT JOIN df ON df.ing_id = target."id"
    WHERE target."id" = i."id"
  `);
};

const SEARCH_INDEX_REVISION = "recipe-search:2026.12.4";

export const reindexAllRecipes = async (db: Database, ifPending = false): Promise<number> => {
  const where = { id: SEARCH_INDEX_REVISION };
  if (ifPending && (await db.prisma.dataMigration.findUnique({ where })) !== null) return 0;
  await db.prisma.$executeRawUnsafe(`
    DELETE FROM "recipe_search" rs
    USING "recipe" r
    WHERE r."id" = rs."recipe_id" AND r."deleted_at" IS NOT NULL
  `);
  const catalogFor = await readFreshCatalogIndexes(db.prisma);
  const recipes = await db.prisma.recipe.findMany({
    where: { deletedAt: null },
    select: { id: true },
  });
  for (const recipe of recipes) {
    await indexRecipe(db, recipe.id, catalogFor);
  }
  await refreshIngredientIdf(db);
  invalidateCatalog(db);
  // Only checkpoint after every recipe is indexed. A failed migration can safely start over.
  await db.prisma.dataMigration.upsert({ where, create: where, update: {} });
  return recipes.length;
};

export const withCollectionIndexRefresh = async <T>(
  tx: Prisma.TransactionClient,
  collectionId: string,
  change: () => Promise<T>,
): Promise<T> => {
  // A concurrent link must either observe the new name or be included in this refresh.
  await tx.$executeRaw`LOCK TABLE collection_recipe IN SHARE ROW EXCLUSIVE MODE`;
  const affected = await tx.$queryRaw<{ recipe_id: string }[]>`
    SELECT rs.recipe_id
    FROM recipe_search rs JOIN collection_recipe cr USING (recipe_id)
    WHERE cr.collection_id = ${collectionId}::uuid
    ORDER BY rs.recipe_id FOR UPDATE OF rs
  `;
  const result = await change();
  if (affected.length === 0) return result;

  // Only the author and collections use weight D. Refresh them in one statement, even for large collections.
  await tx.$executeRaw`
    WITH names AS (
      SELECT r.id, concat_ws(' ', r.source_author, string_agg(c.name, ' ' ORDER BY c.id)) AS text
      FROM recipe r
      LEFT JOIN collection_recipe cr ON cr.recipe_id = r.id
      LEFT JOIN collection c ON c.id = cr.collection_id
      WHERE r.id = ANY(${affected.map((row) => row.recipe_id)}::uuid[])
      GROUP BY r.id
    )
    UPDATE recipe_search rs SET
      tsv_lang = ts_filter(rs.tsv_lang, '{A,B,C}') ||
        setweight(to_tsvector(rs.fts_config::regconfig, names.text), 'D'),
      tsv_simple = ts_filter(rs.tsv_simple, '{A,B,C}') ||
        setweight(to_tsvector('fts_simple', names.text), 'D'),
      updated_at = CURRENT_TIMESTAMP
    FROM names WHERE rs.recipe_id = names.id
  `;
  return result;
};
