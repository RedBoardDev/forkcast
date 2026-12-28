import {
  type GlobalSearchResponse,
  type RecipeSort,
  type RecipeSummary,
  type Season,
  sourceKindSchema,
  tagKindSchema,
} from "@forkcast/core/contracts";
import {
  buildCatalogIndex,
  buildPrefixTsQuery,
  type CatalogIndex,
  extractSafeTokens,
  normalizeSearchText,
  type ParsedNaturalQuery,
  parseNaturalQuery,
  type SearchSeasonTag,
} from "@forkcast/core/domain";
import type { Database } from "../../../../infra/db/port";
import { loadSearchCatalog } from "./indexer";

export type RecipeListAfter =
  | { readonly sort: "recent"; readonly updatedAt: Date; readonly id: string }
  | { readonly sort: "title"; readonly title: string; readonly id: string }
  | { readonly sort: "rating" | "quickest" | "cooked" | "relevance"; readonly offset: number };

export interface SearchQueryInput {
  readonly page?: {
    readonly sort: RecipeSort;
    readonly after: RecipeListAfter | undefined;
  };
  readonly q: string;
  readonly lang: "fr" | "en" | "fi";
  /** A pantry search ranks all matching ids before applying its response limit. */
  readonly limit: number | null;
  readonly favorite?: boolean | undefined;
  readonly toCook?: boolean | undefined;
  readonly maxTime?: number | undefined;
  readonly minRating?: number | undefined;
  readonly season?: Season | undefined;
  readonly collectionId?: string | undefined;
  readonly tagId?: string | undefined;
  readonly cuisine?: string | undefined;
  readonly ingredientId?: string | undefined;
}

const listOrder = {
  title: "r.title, r.id",
  recent: "r.updated_at DESC, r.id DESC",
  rating: "r.rating DESC NULLS LAST, r.updated_at DESC, r.id DESC",
  quickest: "r.total_min ASC NULLS LAST, r.updated_at DESC, r.id DESC",
  cooked:
    "(SELECT count(*) FROM cook_log cl WHERE cl.recipe_id = r.id) DESC, r.updated_at DESC, r.id DESC",
} satisfies Record<Exclude<RecipeSort, "relevance">, string>;

const orderedMatches = async (
  db: Database,
  input: SearchQueryInput,
  query: string,
  params: unknown[],
  rankOrder: string,
  additionalIds: readonly string[] = [],
): Promise<string[]> => {
  let sql: string;
  const bind = (value: unknown) => `$${params.push(value)}`;
  if (input.page === undefined || input.page.sort === "relevance") {
    sql = `SELECT id FROM (${query}) AS ranked`;
    if (additionalIds.length > 0) {
      sql += ` FULL JOIN unnest(${bind(additionalIds)}::uuid[]) WITH ORDINALITY AS exact(id, priority)
        USING (id) ORDER BY exact.priority NULLS LAST, ${rankOrder}`;
    } else {
      sql += ` ORDER BY ${rankOrder}`;
    }
  } else {
    const { sort, after } = input.page;
    const extra =
      additionalIds.length > 0 ? `UNION SELECT unnest(${bind(additionalIds)}::uuid[])` : "";
    sql = `WITH hits AS (${query})
      SELECT r.id FROM recipe r JOIN (SELECT id FROM hits ${extra}) m ON m.id = r.id
      WHERE r.deleted_at IS NULL AND r.scope = 'personal'`;
    if (after?.sort === "recent") {
      sql += ` AND (r.updated_at, r.id) < (${bind(after.updatedAt)}::timestamptz, ${bind(after.id)}::uuid)`;
    } else if (after?.sort === "title") {
      sql += ` AND (r.title, r.id) > (${bind(after.title)}, ${bind(after.id)}::uuid)`;
    }
    sql += ` ORDER BY ${listOrder[sort]}`;
  }
  if (input.limit !== null) sql += ` LIMIT ${bind(input.limit)}`;
  const after = input.page?.after;
  if (after !== undefined && "offset" in after) sql += ` OFFSET ${bind(after.offset)}`;
  const rows = await db.prisma.$queryRawUnsafe<{ id: string }[]>(sql, ...params);
  return rows.map(({ id }) => id);
};

const trgmThresholdForQuery = (cleanText: string): number => {
  const len = cleanText.length;
  if (len <= 4) return 0.65;
  if (len <= 6) return 0.55;
  if (len <= 9) return 0.48;
  return 0.45;
};

const mergeFacets = (
  parsed: ParsedNaturalQuery,
  input: SearchQueryInput,
  catalog: CatalogIndex,
): ParsedNaturalQuery => {
  const includeMap = new Map(parsed.includeIngredients.map((item) => [item.id, item]));
  if (input.ingredientId !== undefined) {
    const entry = catalog.byId.get(input.ingredientId);
    if (entry !== undefined) {
      includeMap.set(entry.id, { id: entry.id, key: entry.key, label: entry.primaryName });
    }
  }
  let maxTotalMin = parsed.maxTotalMin;
  if (input.maxTime !== undefined && input.maxTime > 0) {
    maxTotalMin = maxTotalMin === null ? input.maxTime : Math.min(maxTotalMin, input.maxTime);
  }
  const seasons = new Set<SearchSeasonTag>(parsed.seasons);
  if (input.season !== undefined) seasons.add(input.season);

  return {
    ...parsed,
    includeIngredients: [...includeMap.values()],
    maxTotalMin,
    seasons: [...seasons],
    hasStructuredConstraint:
      parsed.hasStructuredConstraint ||
      input.maxTime !== undefined ||
      input.season !== undefined ||
      input.favorite !== undefined ||
      input.toCook !== undefined ||
      input.minRating !== undefined ||
      input.collectionId !== undefined ||
      input.tagId !== undefined ||
      input.cuisine !== undefined ||
      input.ingredientId !== undefined,
  };
};

const buildHardWhere = (
  parsed: ParsedNaturalQuery,
  input: SearchQueryInput,
  startParamIdx: number,
  options: { relaxCourse?: boolean | undefined } = {},
): { clauses: string[]; params: unknown[] } => {
  const clauses: string[] = ['r."deleted_at" IS NULL', `r."scope" = 'personal'`];
  const params: unknown[] = [];
  let idx = startParamIdx;

  const excludeIds = parsed.excludeIngredients.map((i) => i.id);
  if (excludeIds.length > 0) {
    clauses.push(`NOT (rs."ingredient_ids" && $${idx}::uuid[])`);
    params.push(excludeIds);
    idx++;
  }
  if (parsed.maxTotalMin !== null) {
    clauses.push(`(r."total_min" IS NOT NULL AND r."total_min" <= $${idx})`);
    params.push(parsed.maxTotalMin);
    idx++;
  }
  if (parsed.dietFlags.includes("vegetarian")) clauses.push('rs."is_vegetarian" = TRUE');
  if (parsed.dietFlags.includes("vegan")) clauses.push('rs."is_vegan" = TRUE');
  if (parsed.dietFlags.includes("dairy_free")) clauses.push('rs."is_dairy_free" = TRUE');
  if (parsed.dietFlags.includes("gluten_free")) clauses.push('rs."is_gluten_free" = TRUE');

  if (input.favorite !== undefined) {
    clauses.push(`r."is_favorite" = $${idx}`);
    params.push(input.favorite);
    idx++;
  }
  if (input.toCook !== undefined) {
    clauses.push(`r."to_cook" = $${idx}`);
    params.push(input.toCook);
    idx++;
  }
  if (input.minRating !== undefined) {
    clauses.push(`(r."rating" IS NOT NULL AND r."rating" >= $${idx})`);
    params.push(input.minRating);
    idx++;
  }
  if (input.cuisine !== undefined) {
    clauses.push(`unaccent(lower(COALESCE(r."cuisine", ''))) = $${idx}`);
    params.push(normalizeSearchText(input.cuisine));
    idx++;
  }
  if (input.collectionId !== undefined) {
    clauses.push(
      `EXISTS (SELECT 1 FROM "collection_recipe" cr WHERE cr."recipe_id" = r."id" AND cr."collection_id" = $${idx}::uuid)`,
    );
    params.push(input.collectionId);
    idx++;
  }
  if (input.tagId !== undefined) {
    clauses.push(
      `EXISTS (SELECT 1 FROM "recipe_tag" rt WHERE rt."recipe_id" = r."id" AND rt."tag_id" = $${idx}::uuid)`,
    );
    params.push(input.tagId);
    idx++;
  }
  if (input.season !== undefined) {
    clauses.push(
      `EXISTS (SELECT 1 FROM "recipe_tag" rt JOIN "tag" t ON t."id" = rt."tag_id" WHERE rt."recipe_id" = r."id" AND t."kind" = 'season' AND t."name_norm" = $${idx})`,
    );
    params.push(input.season);
    idx++;
  }
  if (input.ingredientId !== undefined) {
    clauses.push(
      `(rs."ingredient_ids" @> ARRAY[$${idx}::uuid] OR EXISTS (SELECT 1 FROM "recipe_ingredient" ri WHERE ri."recipe_id" = r."id" AND ri."ingredient_id" = $${idx}::uuid))`,
    );
    params.push(input.ingredientId);
    idx++;
  }
  if (!options.relaxCourse && parsed.courses.length > 0) {
    const specific = parsed.courses.filter((c) => c !== "main");
    if (specific.length > 0) {
      clauses.push(`rs."course_tags" && $${idx}::text[]`);
      params.push(specific);
      idx++;
    } else if (parsed.courses.includes("main")) {
      clauses.push(`(rs."course_tags" && ARRAY['main','soup','salad']::text[])`);
    }
  }

  return { clauses, params };
};

const buildVibeScoreExpr = (vibes: readonly string[]): string => {
  if (vibes.length === 0) return "0.0";
  const colMap: Record<string, string> = {
    comfort: 'rs."score_comfort"',
    spicy: 'rs."score_spicy"',
    light: 'rs."score_light"',
    fresh: 'rs."score_fresh"',
    budget: 'rs."score_budget"',
    warm: 'rs."score_warm"',
    creamy: 'rs."score_creamy"',
  };
  const cols = vibes.map((v) => colMap[v]).filter((col): col is string => col !== undefined);
  if (cols.length === 0) return "0.0";
  const avgExpr = `((${cols.join(" + ")}) / ${cols.length}.0)`;
  if (cols.length >= 2) {
    return `(${avgExpr} * 2.2 + LEAST(${cols.join(", ")}) * 1.4)`;
  }
  return `(${avgExpr} * 3.2)`;
};

const runStructuredQuery = async (
  db: Database,
  parsed: ParsedNaturalQuery,
  input: SearchQueryInput,
  catalog: CatalogIndex,
  rawTokens: readonly string[],
  options: { relaxVibe?: boolean; relaxCourse?: boolean } = {},
): Promise<string[]> => {
  const includeIds = parsed.includeIngredients.map((i) => i.id);
  const hard = buildHardWhere(parsed, input, 8, { relaxCourse: options.relaxCourse });
  const whereParts = [...hard.clauses];
  if (includeIds.length > 0) {
    whereParts.push('rs."ingredient_ids" && $1::uuid[]');
  }
  if (!options.relaxVibe && parsed.vibes.length > 0 && includeIds.length === 0) {
    whereParts.push('rs."vibe_tags" && $4::text[]');
  }
  const whereSql = `WHERE ${whereParts.join(" AND ")}`;
  const ftsText = rawTokens.slice(0, 12).join(" ") || "recipe";
  const reqWeights = includeIds.map((id) => catalog.byId.get(id)?.idf ?? 1.0);
  const vibeExpr = buildVibeScoreExpr(parsed.vibes);
  const preferSavoryMain =
    !parsed.courses.includes("dessert") &&
    !parsed.courses.includes("appetizer") &&
    !parsed.courses.includes("breakfast") &&
    !parsed.courses.includes("salad") &&
    !parsed.vibes.includes("light") &&
    !parsed.vibes.includes("fresh");
  const preferMainBonusExpr = preferSavoryMain
    ? `CASE WHEN rs."course_tags" && ARRAY['main','soup']::text[] THEN 0.35 WHEN rs."course_tags" && ARRAY['salad']::text[] THEN 0.05 ELSE -0.15 END`
    : "0.0";
  const langBoost = parsed.vibes.length > 0 ? 0.04 : 0.22;
  return orderedMatches(
    db,
    input,
    `WITH q AS (
       SELECT
         $1::uuid[] AS req_ids,
         $2::float8[] AS req_weights,
         $3::text[] AS req_seasons,
         $4::text[] AS req_vibes,
         websearch_to_tsquery('fts_fr', $5) AS q_fr,
         websearch_to_tsquery('fts_en', $5) AS q_en,
         websearch_to_tsquery('fts_fi', $5) AS q_fi,
         websearch_to_tsquery('fts_simple', $5) AS q_simple
     )
     SELECT r."id", r."updated_at", (
       CASE WHEN COALESCE(array_length(q.req_ids, 1), 0) > 0 THEN
         (
           SELECT count(*)::float8
           FROM unnest(q.req_ids) AS rid
           WHERE rid = ANY(rs."ingredient_ids")
         ) / GREATEST(1, array_length(q.req_ids, 1))::float8 * 2.1
         +
         (
           SELECT COALESCE(SUM(w), 0.0)
           FROM unnest(q.req_ids, q.req_weights) AS t(rid, w)
           WHERE t.rid = ANY(rs."ingredient_ids")
         ) / GREATEST(0.01, (SELECT SUM(w) FROM unnest(q.req_weights) AS w)) * 1.9
         +
         (
           SELECT count(*)::float8
           FROM unnest(q.req_ids) AS rid
           WHERE rid = ANY(rs."title_ingredient_ids")
         ) / GREATEST(1, array_length(q.req_ids, 1))::float8 * 1.15
         +
         (
           SELECT count(*)::float8
           FROM unnest(q.req_ids) AS rid
           WHERE rid = ANY(rs."primary_ingredient_ids")
         ) / GREATEST(1, array_length(q.req_ids, 1))::float8 * 0.45
         +
         CASE
           WHEN array_length(q.req_ids, 1) >= 2
             AND (SELECT count(*) FROM unnest(q.req_ids) AS rid WHERE rid = ANY(rs."ingredient_ids")) = array_length(q.req_ids, 1)
           THEN 2.0
           WHEN array_length(q.req_ids, 1) >= 3
             AND (SELECT count(*) FROM unnest(q.req_ids) AS rid WHERE rid = ANY(rs."ingredient_ids")) >= 2
           THEN 0.85
           ELSE 0.0
         END
       ELSE 0.5 END
       + (${vibeExpr})
       + (${preferMainBonusExpr})
       + CASE WHEN COALESCE(array_length(q.req_seasons, 1), 0) > 0 AND rs."season_tags" && q.req_seasons THEN 1.2 ELSE 0 END
       + GREATEST(
           CASE WHEN rs."fts_config" = 'fts_fr' AND rs."tsv_lang" @@ q.q_fr THEN ts_rank_cd('{0.1, 0.25, 0.6, 1.0}', rs."tsv_lang", q.q_fr, 32) ELSE 0 END,
           CASE WHEN rs."fts_config" = 'fts_en' AND rs."tsv_lang" @@ q.q_en THEN ts_rank_cd('{0.1, 0.25, 0.6, 1.0}', rs."tsv_lang", q.q_en, 32) ELSE 0 END,
           CASE WHEN rs."fts_config" = 'fts_fi' AND rs."tsv_lang" @@ q.q_fi THEN ts_rank_cd('{0.1, 0.25, 0.6, 1.0}', rs."tsv_lang", q.q_fi, 32) ELSE 0 END,
           CASE WHEN rs."tsv_simple" @@ q.q_simple THEN ts_rank_cd('{0.1, 0.25, 0.6, 1.0}', rs."tsv_simple", q.q_simple, 32) * 0.9 ELSE 0 END
         ) * 0.85
       + CASE WHEN rs."language" = $7::text THEN ${langBoost} ELSE 0 END
       + CASE WHEN r."rating" IS NOT NULL THEN (r."rating"::float8 - 3.0) * 0.06 ELSE 0 END
       + CASE WHEN r."is_favorite" THEN 0.05 ELSE 0 END
       + CASE WHEN $6::boolean AND rs."total_min" IS NOT NULL THEN GREATEST(0, (35 - rs."total_min")::float8 / 120.0) ELSE 0 END
     ) AS score
     FROM "recipe" r
     JOIN "recipe_search" rs ON rs."recipe_id" = r."id"
     CROSS JOIN q
     ${whereSql}`,
    [
      includeIds,
      reqWeights,
      [...parsed.seasons],
      [...parsed.vibes],
      ftsText,
      parsed.isQuick,
      input.lang,
      ...hard.params,
    ],
    "score DESC, updated_at DESC, id ASC",
  );
};

export const searchRankedRecipeIds = async (
  db: Database,
  input: SearchQueryInput,
  providedCatalog?: CatalogIndex,
): Promise<{ readonly ids: string[]; readonly parsed: ParsedNaturalQuery }> => {
  const catalog = providedCatalog ?? (await loadSearchCatalog(db, input.lang));
  const parsed = mergeFacets(parseNaturalQuery(input.q, catalog), input, catalog);
  const rawTokens = extractSafeTokens(input.q);
  if (
    parsed.includeIngredients.length === 0 &&
    !parsed.hasStructuredConstraint &&
    (rawTokens.length === 0 || (input.limit === null && parsed.residualTokens.length === 0))
  ) {
    if (input.limit === null) {
      const ids = await orderedMatches(
        db,
        input,
        `SELECT r.id,r.updated_at FROM recipe r WHERE r.deleted_at IS NULL AND r.scope='personal'`,
        [],
        "updated_at DESC, id ASC",
      );
      return { ids, parsed };
    }
    return { ids: [], parsed };
  }

  // Case A: Structured / ingredient / vibe / facet query with no unknown residual terms
  if (
    parsed.residualTokens.length === 0 &&
    (parsed.includeIngredients.length > 0 || parsed.hasStructuredConstraint)
  ) {
    const strictIds = await runStructuredQuery(db, parsed, input, catalog, rawTokens);
    if (strictIds.length > 0) return { ids: strictIds, parsed };

    if (parsed.vibes.length > 0 || parsed.courses.length > 0) {
      const relaxed = await runStructuredQuery(db, parsed, input, catalog, rawTokens, {
        relaxVibe: true,
        relaxCourse: parsed.includeIngredients.length > 0,
      });
      return { ids: relaxed, parsed };
    }
    return { ids: strictIds, parsed };
  }

  // Case B: Multilingual FTS + prefix + structured signal boost
  const ftsTokens = parsed.residualTokens.length > 0 ? parsed.residualTokens : rawTokens;
  const cleanText = ftsTokens.slice(0, 16).join(" ");
  const prefixExpr = buildPrefixTsQuery(ftsTokens);
  const vibeExpr = buildVibeScoreExpr(parsed.vibes);
  const includeIds = parsed.includeIngredients.map((i) => i.id);
  const hard = buildHardWhere(parsed, input, 5);
  if (includeIds.length) hard.clauses.push('rs."ingredient_ids" && $3::uuid[]');
  const hardSql = hard.clauses.join(" AND ");

  const ftsQuery = `WITH q AS (
       SELECT
         websearch_to_tsquery('fts_fr', $1) AS q_fr,
         websearch_to_tsquery('fts_en', $1) AS q_en,
         websearch_to_tsquery('fts_fi', $1) AS q_fi,
         websearch_to_tsquery('fts_simple', $1) AS q_simple,
         CASE WHEN $2::text IS NOT NULL THEN to_tsquery('fts_simple', $2) ELSE NULL END AS q_prefix,
         $3::uuid[] AS req_ids,
         $4::text[] AS req_seasons
     )
     SELECT r."id", r."is_favorite", (
       GREATEST(
         CASE WHEN rs."fts_config" = 'fts_fr' AND rs."tsv_lang" @@ q.q_fr THEN ts_rank_cd('{0.1, 0.25, 0.6, 1.0}', rs."tsv_lang", q.q_fr, 32) * 1.10 ELSE 0 END,
         CASE WHEN rs."fts_config" = 'fts_en' AND rs."tsv_lang" @@ q.q_en THEN ts_rank_cd('{0.1, 0.25, 0.6, 1.0}', rs."tsv_lang", q.q_en, 32) * 1.10 ELSE 0 END,
         CASE WHEN rs."fts_config" = 'fts_fi' AND rs."tsv_lang" @@ q.q_fi THEN ts_rank_cd('{0.1, 0.25, 0.6, 1.0}', rs."tsv_lang", q.q_fi, 32) * 1.10 ELSE 0 END,
         CASE WHEN rs."tsv_simple" @@ q.q_simple THEN ts_rank_cd('{0.1, 0.25, 0.6, 1.0}', rs."tsv_simple", q.q_simple, 32) * 1.0 ELSE 0 END,
         CASE WHEN q.q_prefix IS NOT NULL AND rs."tsv_simple" @@ q.q_prefix THEN ts_rank_cd('{0.1, 0.25, 0.6, 1.0}', rs."tsv_simple", q.q_prefix, 32) * 0.90 ELSE 0 END
       )
       + CASE WHEN COALESCE(array_length(q.req_ids, 1), 0) > 0 THEN
           (SELECT count(*)::float8 FROM unnest(q.req_ids) AS rid WHERE rid = ANY(rs."ingredient_ids"))
           / GREATEST(1, array_length(q.req_ids, 1))::float8 * 0.6
         ELSE 0.0 END
       + (${vibeExpr}) * 0.35
       + CASE WHEN COALESCE(array_length(q.req_seasons, 1), 0) > 0 AND rs."season_tags" && q.req_seasons THEN 0.35 ELSE 0 END
     ) AS score
     FROM "recipe" r
     JOIN "recipe_search" rs ON rs."recipe_id" = r."id"
     CROSS JOIN q
     WHERE (
       (rs."fts_config" = 'fts_fr' AND rs."tsv_lang" @@ q.q_fr)
       OR (rs."fts_config" = 'fts_en' AND rs."tsv_lang" @@ q.q_en)
       OR (rs."fts_config" = 'fts_fi' AND rs."tsv_lang" @@ q.q_fi)
       OR (rs."tsv_simple" @@ q.q_simple)
       OR (q.q_prefix IS NOT NULL AND rs."tsv_simple" @@ q.q_prefix)
     )
     AND ${hardSql}`;
  const ftsParams = [cleanText, prefixExpr, includeIds, [...parsed.seasons], ...hard.params];
  const canRescue = ftsTokens.length <= 3 && cleanText.length >= 4 && cleanText.length <= 48;
  const rankedFts = () =>
    orderedMatches(db, input, ftsQuery, [...ftsParams], "score DESC, is_favorite DESC, id ASC");
  if (!canRescue) return { ids: await rankedFts(), parsed };

  // The typo threshold applies to the whole result set, independent of the requested page.
  const ftsIds =
    input.page === undefined
      ? await rankedFts()
      : await orderedMatches(
          db,
          { ...input, page: { sort: "relevance", after: undefined }, limit: 3 },
          ftsQuery,
          [...ftsParams],
          "score DESC, is_favorite DESC, id ASC",
        );
  if (ftsIds.length >= 3) {
    return { ids: input.page === undefined ? ftsIds : await rankedFts(), parsed };
  }
  if (input.page === undefined && ftsIds.length === input.limit) return { ids: ftsIds, parsed };

  // Case C: Trigram + Double Metaphone + bounded Levenshtein typo rescue
  const thresh = trgmThresholdForQuery(cleanText);
  const maxLevenshtein = cleanText.length >= 7 ? 2 : 1;
  const allowPhonetic = ftsTokens.length === 1 && cleanText.length >= 6 && cleanText.length <= 32;
  const trgmHard = buildHardWhere(parsed, input, 5);
  if (includeIds.length) {
    trgmHard.params.push(includeIds);
    trgmHard.clauses.push(`rs."ingredient_ids" && $${4 + trgmHard.params.length}::uuid[]`);
  }
  const trgmHardSql = trgmHard.clauses.join(" AND ");

  const trgmIds = await orderedMatches(
    db,
    input,
    `WITH qm AS (
       SELECT dmetaphone($1) AS dm1, dmetaphone_alt($1) AS dm2
     ),
     scored AS (
       SELECT
         r."id",
         r."is_favorite",
         word_similarity($1, rs."title_norm") AS title_sim,
         word_similarity($1, rs."search_trgm_text") AS body_sim,
         COALESCE((
           SELECT MAX(
             CASE
               WHEN levenshtein_less_equal(w, $1, 3) <= $3
                 THEN 1.0 - (levenshtein_less_equal(w, $1, 3)::float8 / GREATEST(length(w), length($1))::float8)
               WHEN $4::boolean
                    AND length(qm.dm1) >= 4
                    AND (dmetaphone(w) IN (qm.dm1, qm.dm2) OR dmetaphone_alt(w) IN (qm.dm1, qm.dm2))
                    AND levenshtein_less_equal(w, $1, 4) <= 4
                    AND word_similarity($1, w) >= 0.25
                 THEN 0.72 - (levenshtein_less_equal(w, $1, 4)::float8 * 0.04)
               ELSE 0.0
             END
           )
           FROM unnest(rs."title_words") AS w
           WHERE abs(length(w) - length($1)) <= 3
         ), 0.0) AS phonetic_sim
       FROM "recipe" r
       JOIN "recipe_search" rs ON rs."recipe_id" = r."id"
       CROSS JOIN qm
       WHERE (
         word_similarity($1, rs."title_norm") >= $2
         OR word_similarity($1, rs."search_trgm_text") >= ($2 + 0.08)
         OR EXISTS (
           SELECT 1 FROM unnest(rs."title_words") AS w
           WHERE abs(length(w) - length($1)) <= 3
             AND (
               levenshtein_less_equal(w, $1, 3) <= $3
               OR (
                 $4::boolean
                 AND length(qm.dm1) >= 4
                 AND (dmetaphone(w) IN (qm.dm1, qm.dm2) OR dmetaphone_alt(w) IN (qm.dm1, qm.dm2))
                 AND levenshtein_less_equal(w, $1, 4) <= 4
                 AND word_similarity($1, w) >= 0.25
               )
             )
         )
       )
       AND ${trgmHardSql}
     )
     SELECT * FROM scored`,
    [cleanText, thresh, maxLevenshtein, allowPhonetic, ...trgmHard.params],
    "GREATEST(title_sim * 1.15, body_sim * 0.85, phonetic_sim * 1.05) DESC, is_favorite DESC, id ASC",
    ftsIds,
  );
  return { ids: trgmIds, parsed };
};

export const searchMatchingRecipeIds = async (
  db: Database,
  input: SearchQueryInput,
): Promise<string[]> => {
  if (input.q === "" && input.page !== undefined) {
    const empty = buildCatalogIndex([]);
    const facets = mergeFacets(parseNaturalQuery("", empty), input, empty);
    const hard = buildHardWhere(facets, input, 1);
    return orderedMatches(
      db,
      input,
      `SELECT r.id FROM recipe r LEFT JOIN recipe_search rs ON rs.recipe_id = r.id
       WHERE ${hard.clauses.join(" AND ")}`,
      hard.params,
      listOrder.recent,
    );
  }
  const { ids } = await searchRankedRecipeIds(db, input);
  return ids;
};

export const hydrateRecipeSummaries = async (
  db: Database,
  orderedIds: readonly string[],
): Promise<RecipeSummary[]> => {
  if (orderedIds.length === 0) return [];
  const rows = await db.prisma.recipe.findMany({
    where: { id: { in: [...orderedIds] }, scope: "personal", deletedAt: null },
    select: {
      id: true,
      title: true,
      cuisine: true,
      servings: true,
      totalMin: true,
      rating: true,
      isFavorite: true,
      toCook: true,
      sourceKind: true,
      imageAssetId: true,
      imageAsset: { select: { thumbhash: true } },
      updatedAt: true,
      tags: { select: { tag: { select: { id: true, name: true, kind: true } } } },
      collections: { select: { collectionId: true } },
      _count: { select: { cookLogs: true } },
    },
  });

  const byId = new Map<string, RecipeSummary>(
    rows.map((recipe) => [
      recipe.id,
      {
        id: recipe.id,
        title: recipe.title,
        cuisine: recipe.cuisine,
        servings: recipe.servings,
        totalMin: recipe.totalMin,
        rating: recipe.rating,
        isFavorite: recipe.isFavorite,
        toCook: recipe.toCook,
        cookCount: recipe._count.cookLogs,
        sourceKind: recipe.sourceKind === null ? null : sourceKindSchema.parse(recipe.sourceKind),
        imageAssetId: recipe.imageAssetId,
        imageThumbhash: recipe.imageAsset?.thumbhash ?? null,
        tags: recipe.tags.map((entry) => ({
          id: entry.tag.id,
          name: entry.tag.name,
          kind: tagKindSchema.parse(entry.tag.kind),
        })),
        collectionIds: recipe.collections.map((entry) => entry.collectionId),
        updatedAt: recipe.updatedAt.toISOString(),
      },
    ]),
  );

  return orderedIds
    .map((id) => byId.get(id))
    .filter((summary): summary is RecipeSummary => summary !== undefined);
};

export const publicIntent = (parsed: ParsedNaturalQuery): GlobalSearchResponse["parsedIntent"] => ({
  includeIngredients: [...parsed.includeIngredients],
  excludeIngredients: [...parsed.excludeIngredients],
  dietFlags: [...parsed.dietFlags],
  maxTotalMin: parsed.maxTotalMin,
  isQuick: parsed.isQuick,
  courses: [...parsed.courses],
  seasons: [...parsed.seasons],
  vibes: [...parsed.vibes],
});

export const runGlobalSearch = async (
  db: Database,
  input: SearchQueryInput,
): Promise<GlobalSearchResponse> => {
  const catalog = await loadSearchCatalog(db, input.lang);
  const { ids, parsed } = await searchRankedRecipeIds(db, input, catalog);
  const normQ = normalizeSearchText(input.q)
    .replace(/[^a-z0-9\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 64);

  const [recipes, ingredientRows, tagRows, collectionRows] = await Promise.all([
    hydrateRecipeSummaries(db, ids),
    normQ === ""
      ? Promise.resolve([])
      : db.prisma.$queryRawUnsafe<
          { id: string; key: string; name: string; recipe_count: number }[]
        >(
          `WITH matched AS (
             SELECT
               i."id",
               i."key",
               MAX(
                 CASE
                   WHEN ia."name_norm" = $1 THEN 1.0
                   WHEN ia."name_norm" LIKE ($1 || '%') THEN 0.88
                   WHEN word_similarity($1, ia."name_norm") >= 0.55 THEN word_similarity($1, ia."name_norm") * 0.8
                   ELSE 0.0
                 END
               ) AS score
             FROM "ingredient" i
             JOIN "ingredient_alias" ia ON ia."ingredient_id" = i."id"
             WHERE i."status" <> 'deprecated'
               AND (
                 ia."name_norm" = $1
                 OR ia."name_norm" LIKE ($1 || '%')
                 OR word_similarity($1, ia."name_norm") >= 0.55
               )
             GROUP BY i."id", i."key"
           )
           SELECT
             m."id",
             m."key",
             COALESCE(
               (SELECT "name" FROM "ingredient_alias" WHERE "ingredient_id" = m."id" AND "lang" = $2 AND "is_primary" = TRUE LIMIT 1),
               (SELECT "name" FROM "ingredient_alias" WHERE "ingredient_id" = m."id" AND "is_primary" = TRUE LIMIT 1),
               m."key"
             ) AS "name",
             (
               SELECT count(*)::int
               FROM "recipe_search" rs
               JOIN "recipe" r ON r."id" = rs."recipe_id"
               WHERE r."deleted_at" IS NULL AND r."scope" = 'personal' AND m."id" = ANY(rs."ingredient_ids")
             ) AS "recipe_count"
           FROM matched m
           ORDER BY m.score DESC, "recipe_count" DESC, m."key" ASC
           LIMIT 6`,
          normQ,
          input.lang,
        ),
    normQ === ""
      ? Promise.resolve([])
      : db.prisma.$queryRawUnsafe<
          { id: string; name: string; kind: string; recipe_count: number }[]
        >(
          `SELECT
             t."id",
             t."name",
             t."kind",
             count(DISTINCT r."id")::int AS "recipe_count"
           FROM "tag" t
           LEFT JOIN "recipe_tag" rt ON rt."tag_id" = t."id"
           LEFT JOIN "recipe" r ON r."id" = rt."recipe_id" AND r."deleted_at" IS NULL AND r."scope" = 'personal'
           WHERE t."name_norm" LIKE ($1 || '%')
              OR word_similarity($1, t."name_norm") >= 0.55
           GROUP BY t."id", t."name", t."kind"
           ORDER BY "recipe_count" DESC, t."name" ASC
           LIMIT 6`,
          normQ,
        ),
    normQ === ""
      ? Promise.resolve([])
      : db.prisma.$queryRawUnsafe<
          {
            id: string;
            name: string;
            emoji: string | null;
            recipe_count: number;
            created_at: Date;
            updated_at: Date;
          }[]
        >(
          `SELECT
             c."id",
             c."name",
             c."emoji",
             c."created_at",
             c."updated_at",
             count(DISTINCT r."id")::int AS "recipe_count"
           FROM "collection" c
           LEFT JOIN "collection_recipe" cr ON cr."collection_id" = c."id"
           LEFT JOIN "recipe" r ON r."id" = cr."recipe_id" AND r."deleted_at" IS NULL AND r."scope" = 'personal'
           WHERE c."name_norm" LIKE ($1 || '%')
              OR word_similarity($1, c."name_norm") >= 0.55
           GROUP BY c."id", c."name", c."emoji", c."created_at", c."updated_at"
           ORDER BY "recipe_count" DESC, c."name" ASC
           LIMIT 6`,
          normQ,
        ),
  ]);

  return {
    recipes,
    ingredients: ingredientRows.map((row) => ({
      id: row.id,
      key: row.key,
      name: row.name,
      recipeCount: row.recipe_count,
    })),
    tags: tagRows.map((row) => ({
      id: row.id,
      name: row.name,
      kind: tagKindSchema.parse(row.kind),
      recipeCount: row.recipe_count,
    })),
    collections: collectionRows.map((row) => ({
      id: row.id,
      name: row.name,
      emoji: row.emoji,
      recipeCount: row.recipe_count,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    })),
    parsedIntent: publicIntent(parsed),
  };
};
