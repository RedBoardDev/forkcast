import { ERROR_CODES, type getLibraryFacets, tagKindSchema } from "@forkcast/core/contracts";
import type { AppDeps } from "../../../../../app/deps";
import type { Database } from "../../../../../infra/db/port";
import { AppError } from "../../../../../kit/errors/app-error";
import type { RouteHandler } from "../../../../../kit/routes/register-route";

const RECENT_WINDOW_DAYS = 14;

const loadLibraryFacets = async (db: Database) => {
  const recentCutoff = new Date(Date.now() - RECENT_WINDOW_DAYS * 86_400_000);
  const activePersonal = { scope: "personal", deletedAt: null } as const;

  const [all, favorites, toCook, recent, cuisineRows, tags, collections] = await Promise.all([
    db.prisma.recipe.count({ where: activePersonal }),
    db.prisma.recipe.count({ where: { ...activePersonal, isFavorite: true } }),
    db.prisma.recipe.count({ where: { ...activePersonal, toCook: true } }),
    db.prisma.recipe.count({ where: { ...activePersonal, updatedAt: { gte: recentCutoff } } }),
    db.prisma.recipe.findMany({
      where: { ...activePersonal, cuisine: { not: null } },
      distinct: ["cuisine"],
      select: { cuisine: true },
      orderBy: { cuisine: "asc" },
    }),
    db.prisma.tag.findMany({
      orderBy: [{ kind: "asc" }, { name: "asc" }],
      include: {
        _count: {
          select: { recipes: { where: { recipe: activePersonal } } },
        },
      },
    }),
    db.prisma.collection.findMany({
      orderBy: { name: "asc" },
      include: {
        _count: {
          select: { recipes: { where: { recipe: activePersonal } } },
        },
      },
    }),
  ]);

  return {
    counts: { all, favorites, toCook, recent },
    cuisines: cuisineRows
      .map((row) => row.cuisine)
      .filter((cuisine): cuisine is string => cuisine !== null && cuisine.trim() !== ""),
    tags: tags.map((tag) => ({
      id: tag.id,
      name: tag.name,
      kind: tagKindSchema.parse(tag.kind),
      recipeCount: tag._count.recipes,
    })),
    collections: collections.map((collection) => ({
      id: collection.id,
      name: collection.name,
      emoji: collection.emoji,
      recipeCount: collection._count.recipes,
      createdAt: collection.createdAt.toISOString(),
      updatedAt: collection.updatedAt.toISOString(),
    })),
  };
};

export const getLibraryFacetsHandler =
  ({ db }: AppDeps): RouteHandler<typeof getLibraryFacets> =>
  async () =>
    loadLibraryFacets(db);

export const notFoundError = (entity: string): AppError =>
  new AppError({ code: ERROR_CODES.NOT_FOUND, status: 404, message: `${entity} not found` });
