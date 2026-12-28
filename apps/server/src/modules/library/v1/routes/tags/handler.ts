import { type createTag, type listTags, tagKindSchema } from "@forkcast/core/contracts";
import type { AppDeps } from "../../../../../app/deps";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { mapLibraryWriteError, normalizeLabel } from "../../shared/normalize";

const activePersonal = { scope: "personal", deletedAt: null } as const;

export const listTagsHandler =
  ({ db }: AppDeps): RouteHandler<typeof listTags> =>
  async () => {
    const rows = await db.prisma.tag.findMany({
      orderBy: [{ kind: "asc" }, { name: "asc" }],
      include: { _count: { select: { recipes: { where: { recipe: activePersonal } } } } },
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        name: row.name,
        kind: tagKindSchema.parse(row.kind),
        recipeCount: row._count.recipes,
      })),
    };
  };

export const createTagHandler =
  ({ db }: AppDeps): RouteHandler<typeof createTag> =>
  async (request) => {
    const name = request.body.name.trim();
    try {
      const created = await db.prisma.tag.create({
        data: { name, nameNorm: normalizeLabel(name), kind: "user" },
        include: { _count: { select: { recipes: { where: { recipe: activePersonal } } } } },
      });
      return {
        id: created.id,
        name: created.name,
        kind: tagKindSchema.parse(created.kind),
        recipeCount: created._count.recipes,
      };
    } catch (error) {
      return mapLibraryWriteError(error, "A tag with this name already exists");
    }
  };
