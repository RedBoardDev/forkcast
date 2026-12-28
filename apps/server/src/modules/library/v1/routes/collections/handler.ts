import type {
  createCollection,
  deleteCollection,
  listCollections,
  updateCollection,
} from "@forkcast/core/contracts";
import type { AppDeps } from "../../../../../app/deps";
import type { Database } from "../../../../../infra/db/port";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { withCollectionIndexRefresh } from "../../../../search/exposed";
import { mapLibraryWriteError, normalizeLabel } from "../../shared/normalize";
import { notFoundError } from "../get-library-facets/handler";

const activePersonal = { scope: "personal", deletedAt: null } as const;

const collectionInclude = {
  _count: { select: { recipes: { where: { recipe: activePersonal } } } },
} as const;

const toSummary = (row: {
  id: string;
  name: string;
  emoji: string | null;
  createdAt: Date;
  updatedAt: Date;
  _count: { recipes: number };
}) => ({
  id: row.id,
  name: row.name,
  emoji: row.emoji,
  recipeCount: row._count.recipes,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

const findCollections = (db: Database) =>
  db.prisma.collection.findMany({ orderBy: { name: "asc" }, include: collectionInclude });

export const listCollectionsHandler =
  ({ db }: AppDeps): RouteHandler<typeof listCollections> =>
  async () => ({
    items: (await findCollections(db)).map(toSummary),
  });

export const createCollectionHandler =
  ({ db }: AppDeps): RouteHandler<typeof createCollection> =>
  async (request) => {
    const name = request.body.name.trim();
    const emoji = request.body.emoji ?? null;
    try {
      const created = await db.prisma.collection.create({
        data: { name, nameNorm: normalizeLabel(name), emoji },
        include: collectionInclude,
      });
      return toSummary(created);
    } catch (error) {
      return mapLibraryWriteError(error, "A collection with this name already exists");
    }
  };

export const updateCollectionHandler =
  ({ db }: AppDeps): RouteHandler<typeof updateCollection> =>
  async (request) => {
    const nextName = request.body.name?.trim();
    try {
      const updated = await db.prisma.$transaction(async (tx) => {
        const update = () =>
          tx.collection.update({
            where: { id: request.params.id },
            data: {
              ...(nextName === undefined
                ? {}
                : { name: nextName, nameNorm: normalizeLabel(nextName) }),
              ...(request.body.emoji === undefined ? {} : { emoji: request.body.emoji }),
              updatedAt: new Date(),
            },
            include: collectionInclude,
          });
        return nextName === undefined
          ? update()
          : withCollectionIndexRefresh(tx, request.params.id, update);
      });
      return toSummary(updated);
    } catch (error) {
      return mapLibraryWriteError(error, "A collection with this name already exists");
    }
  };

export const deleteCollectionHandler =
  ({ db }: AppDeps): RouteHandler<typeof deleteCollection> =>
  async (request) => {
    const deleted = await db.prisma.$transaction((tx) =>
      withCollectionIndexRefresh(tx, request.params.id, () =>
        tx.collection.deleteMany({ where: { id: request.params.id } }),
      ),
    );
    if (deleted.count === 0) throw notFoundError("Collection");
  };
