import type { Database } from "../../../../../infra/db/port";

/** Ids among `ids` that already have a row, trashed or not. */
export const findExistingRecipeIds = async (db: Database, ids: readonly string[]) => {
  const rows = await db.prisma.recipe.findMany({
    where: { id: { in: [...ids] } },
    select: { id: true },
  });
  return new Set(rows.map((row) => row.id));
};
