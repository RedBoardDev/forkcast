import type { Database } from "../../../../../infra/db/port";

export interface TrgmCandidateRow {
  readonly queryNorm: string;
  readonly id: string;
  readonly key: string;
  readonly score: number;
}

/**
 * Runs a single batched pg_trgm similarity lookup for all unresolved normalized ingredient names,
 * returning up to 3 ranked candidates per query string.
 */
export const findTrgmCandidatesBatch = async (
  db: Database,
  normalizedNames: readonly string[],
): Promise<Map<string, TrgmCandidateRow[]>> => {
  const unique = [...new Set(normalizedNames.filter((name) => name.length >= 2))];
  const byQuery = new Map<string, TrgmCandidateRow[]>();
  if (unique.length === 0) return byQuery;

  const rows = await db.prisma.$queryRawUnsafe<
    { query_norm: string; id: string; key: string; score: number }[]
  >(
    `WITH queries AS (
       SELECT DISTINCT q
       FROM unnest($1::text[]) AS q
       WHERE length(q) >= 2
     ),
     scored AS (
       SELECT
         q.q AS query_norm,
         i."id",
         i."key",
         MAX(
           GREATEST(
             similarity(q.q, ia."name_norm"),
             word_similarity(q.q, ia."name_norm") * 0.92
           )
         )::float8 AS score
       FROM queries q
       JOIN "ingredient_alias" ia
         ON ia."name_norm" % q.q
         OR similarity(q.q, ia."name_norm") >= 0.30
         OR word_similarity(q.q, ia."name_norm") >= 0.50
       JOIN "ingredient" i
         ON i."id" = ia."ingredient_id"
         AND i."status" <> 'deprecated'
       GROUP BY q.q, i."id", i."key"
     ),
     ranked AS (
       SELECT
         query_norm,
         "id",
         "key",
         score,
         ROW_NUMBER() OVER (PARTITION BY query_norm ORDER BY score DESC, "key" ASC) AS rn
       FROM scored
       WHERE score >= 0.30
     )
     SELECT query_norm, "id", "key", score
     FROM ranked
     WHERE rn <= 3
     ORDER BY query_norm ASC, rn ASC`,
    unique,
  );

  for (const row of rows) {
    const list = byQuery.get(row.query_norm) ?? [];
    list.push({
      queryNorm: row.query_norm,
      id: row.id,
      key: row.key,
      score: Math.min(1, Math.max(0, Math.round(row.score * 10000) / 10000)),
    });
    byQuery.set(row.query_norm, list);
  }
  return byQuery;
};
