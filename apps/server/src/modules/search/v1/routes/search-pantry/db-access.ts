import type { Database } from "../../../../../infra/db/port";

export const findPantryRecipes = (db: Database, ids: readonly string[]) =>
  db.prisma.recipe.findMany({
    where: { id: { in: [...ids] }, deletedAt: null, scope: "personal" },
    select: {
      id: true,
      servings: true,
      lines: {
        orderBy: { position: "asc" },
        select: {
          id: true,
          ingredientId: true,
          nameText: true,
          matchStatus: true,
          note: true,
          rawText: true,
          unitId: true,
          unitRaw: true,
          quantityMin: true,
          quantityMax: true,
          packSize: true,
          packUnitId: true,
          optional: true,
          qtyOrigin: true,
        },
      },
    },
  });
export const findPantryMeasures = (db: Database) =>
  db.prisma.unit.findMany({
    select: {
      id: true,
      toBase: true,
      dimension: true,
      system: true,
      conversions: { select: { ingredientId: true, unitId: true, gramsPerUnit: true } },
    },
  });
