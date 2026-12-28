import type {
  createCookLog,
  listCookLogs,
  patchRecipeFlags,
  setRecipeCollections,
  setRecipeTags,
} from "@forkcast/core/contracts";
import type { AppDeps } from "../../../../../app/deps";
import type { Prisma } from "../../../../../infra/db/generated/client";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { indexRecipeInTx } from "../../../../search/exposed";
import { mapLibraryWriteError } from "../../shared/normalize";
import { notFoundError } from "../get-library-facets/handler";

const ensureActivePersonalRecipe = async (
  prisma: Prisma.TransactionClient,
  id: string,
): Promise<void> => {
  const [recipe] = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM recipe WHERE id = ${id}::uuid AND deleted_at IS NULL AND scope = 'personal'
    FOR NO KEY UPDATE
  `;
  if (recipe === undefined) throw notFoundError("Recipe");
};

export const patchRecipeFlagsHandler =
  ({ db }: AppDeps): RouteHandler<typeof patchRecipeFlags> =>
  async (request) => {
    const { isFavorite, toCook, rating } = request.body;
    return db.prisma.$transaction(async (tx) => {
      await ensureActivePersonalRecipe(tx, request.params.id);
      return tx.recipe.update({
        where: { id: request.params.id },
        data: {
          ...(isFavorite === undefined ? {} : { isFavorite }),
          ...(toCook === undefined ? {} : { toCook }),
          ...(rating === undefined ? {} : { rating }),
        },
        select: { id: true, isFavorite: true, toCook: true, rating: true },
      });
    });
  };

export const setRecipeCollectionsHandler =
  ({ db }: AppDeps): RouteHandler<typeof setRecipeCollections> =>
  async (request) => {
    const uniqueIds = [...new Set(request.body.collectionIds.map((id) => id.toLowerCase()))];
    try {
      await db.prisma.$transaction(async (tx) => {
        await ensureActivePersonalRecipe(tx, request.params.id);
        await tx.collectionRecipe.deleteMany({ where: { recipeId: request.params.id } });
        if (uniqueIds.length > 0) {
          await tx.collectionRecipe.createMany({
            data: uniqueIds.map((collectionId) => ({
              recipeId: request.params.id,
              collectionId,
            })),
          });
        }
        await indexRecipeInTx(tx, request.params.id);
      });
      return { collectionIds: uniqueIds };
    } catch (error) {
      return mapLibraryWriteError(error, "Collection link conflict");
    }
  };

export const setRecipeTagsHandler =
  ({ db }: AppDeps): RouteHandler<typeof setRecipeTags> =>
  async (request) => {
    const uniqueIds = [...new Set(request.body.tagIds.map((id) => id.toLowerCase()))];
    try {
      await db.prisma.$transaction(async (tx) => {
        await ensureActivePersonalRecipe(tx, request.params.id);
        await tx.recipeTag.deleteMany({ where: { recipeId: request.params.id } });
        if (uniqueIds.length > 0) {
          await tx.recipeTag.createMany({
            data: uniqueIds.map((tagId) => ({
              recipeId: request.params.id,
              tagId,
            })),
          });
        }
        await indexRecipeInTx(tx, request.params.id);
      });
      return { tagIds: uniqueIds };
    } catch (error) {
      return mapLibraryWriteError(error, "Tag link conflict");
    }
  };

export const listCookLogsHandler =
  ({ db }: AppDeps): RouteHandler<typeof listCookLogs> =>
  async (request) => {
    const recipe = await db.prisma.recipe.findFirst({
      where: { id: request.params.id, deletedAt: null, scope: "personal" },
      select: {
        cookLogs: { orderBy: [{ cookedAt: "desc" }, { id: "desc" }], take: 50 },
      },
    });
    if (recipe === null) throw notFoundError("Recipe");
    return {
      items: recipe.cookLogs.map((row) => ({
        id: row.id,
        recipeId: row.recipeId,
        cookedAt: row.cookedAt.toISOString(),
        rating: row.rating,
        note: row.note,
        servings: row.servings,
      })),
    };
  };

export const createCookLogHandler =
  ({ db }: AppDeps): RouteHandler<typeof createCookLog> =>
  async (request) => {
    const rating = request.body.rating ?? null;
    const note =
      request.body.note === undefined || request.body.note === "" ? null : request.body.note;
    const servings = request.body.servings ?? null;

    const created = await db.prisma.$transaction(async (tx) => {
      await ensureActivePersonalRecipe(tx, request.params.id);
      const log = await tx.cookLog.create({
        data: {
          recipeId: request.params.id,
          rating,
          note,
          servings,
        },
      });
      if (rating !== null) {
        await tx.recipe.update({
          where: { id: request.params.id },
          data: { rating },
        });
      }
      return log;
    });

    return {
      id: created.id,
      recipeId: created.recipeId,
      cookedAt: created.cookedAt.toISOString(),
      rating: created.rating,
      note: created.note,
      servings: created.servings,
    };
  };
