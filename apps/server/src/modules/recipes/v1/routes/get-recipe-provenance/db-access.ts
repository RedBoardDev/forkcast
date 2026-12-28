import type { Database } from "../../../../../infra/db/port";

export const findRecipeProvenance = (db: Database, id: string) =>
  db.prisma.recipe.findFirst({
    where: { id, deletedAt: null },
    select: {
      id: true,
      provenance: {
        orderBy: [{ ordinal: "asc" }, { id: "asc" }],
        select: { id: true, kind: true, textContent: true, assetId: true },
      },
    },
  });
