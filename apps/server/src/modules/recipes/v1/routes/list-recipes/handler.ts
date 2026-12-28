import {
  type listRecipes,
  type RecipeSort,
  type RecipeSummary,
  sourceKindSchema,
  tagKindSchema,
} from "@forkcast/core/contracts";
import { z } from "zod";
import type { AppDeps } from "../../../../../app/deps";
import { decodeCursor, encodeCursor } from "../../../../../kit/pagination/cursor";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { type RecipeListAfter, searchMatchingRecipeIds } from "../../../../search/exposed";
import { findRecipesByIds, type RecipeSummaryRow } from "./db-access";

const recentCursor = z.object({
  sort: z.literal("recent"),
  updatedAt: z.iso.datetime(),
  id: z.uuid(),
});
const titleCursor = z.object({ sort: z.literal("title"), title: z.string(), id: z.uuid() });
const offsetCursor = (sort: "rating" | "quickest" | "cooked" | "relevance") =>
  z.object({ sort: z.literal(sort), offset: z.number().int().nonnegative() });

const decodeAfter = (cursor: string, sort: RecipeSort): RecipeListAfter => {
  if (sort === "title") return decodeCursor(cursor, titleCursor);
  if (sort === "recent") {
    const key = decodeCursor(cursor, recentCursor);
    return { ...key, updatedAt: new Date(key.updatedAt) };
  }
  return decodeCursor(cursor, offsetCursor(sort));
};

const toRecipeSummary = (recipe: RecipeSummaryRow): RecipeSummary => ({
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
});

export const listRecipesHandler =
  ({ db }: AppDeps): RouteHandler<typeof listRecipes> =>
  async (request) => {
    const {
      cursor,
      limit,
      sort,
      q,
      favorite,
      toCook,
      collectionId,
      tagId,
      ingredientId,
      season,
      cuisine,
      maxTime,
      minRating,
    } = request.query;

    const after = cursor === undefined ? undefined : decodeAfter(cursor, sort);
    const currentOffset = after !== undefined && "offset" in after ? after.offset : 0;
    const queryText = q?.trim() ?? "";
    const baseFilters = {
      favorite,
      toCook,
      collectionId,
      tagId,
      ingredientId,
      season,
      cuisine,
      maxTime,
      minRating,
    };

    const matchedIds = await searchMatchingRecipeIds(db, {
      q: queryText,
      lang: "fr",
      limit: limit + 1,
      page: { sort: queryText === "" && sort === "relevance" ? "recent" : sort, after },
      ...baseFilters,
    });
    const rows = await findRecipesByIds(db, matchedIds);
    const page = rows.slice(0, limit);
    const last = page.at(-1);

    const nextKey =
      last === undefined
        ? undefined
        : sort === "recent"
          ? { sort, updatedAt: last.updatedAt.toISOString(), id: last.id }
          : sort === "title"
            ? { sort, title: last.title, id: last.id }
            : { sort, offset: currentOffset + page.length };

    return {
      items: page.map(toRecipeSummary),
      nextCursor: rows.length > limit && nextKey !== undefined ? encodeCursor(nextKey) : null,
    };
  };
