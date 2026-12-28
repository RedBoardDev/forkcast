import type { Prisma } from "../../../../../infra/db/generated/client";
import type { Database } from "../../../../../infra/db/port";

const RECIPE_SUMMARY_SELECT = {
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
} satisfies Prisma.RecipeSelect;

export type RecipeSummaryRow = Prisma.RecipeGetPayload<{ select: typeof RECIPE_SUMMARY_SELECT }>;

/** Loads personal active recipe summaries preserving the caller's ranked id order. */
export const findRecipesByIds = async (
  db: Database,
  orderedIds: readonly string[],
): Promise<RecipeSummaryRow[]> => {
  if (orderedIds.length === 0) return [];
  const rows = await db.prisma.recipe.findMany({
    where: { id: { in: [...orderedIds] }, scope: "personal", deletedAt: null },
    select: RECIPE_SUMMARY_SELECT,
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  return orderedIds
    .map((id) => byId.get(id))
    .filter((row): row is RecipeSummaryRow => row !== undefined);
};
