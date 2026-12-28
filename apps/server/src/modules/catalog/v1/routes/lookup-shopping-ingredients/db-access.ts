import type { Database } from "../../../../../infra/db/port";
import { aliasFilter } from "../../shared/alias-filter";

export const findShoppingIngredients = (db: Database, ids: string[], names: string[]) => {
  const relevant = aliasFilter(names);
  return db.prisma.ingredient.findMany({
    where: {
      OR: [{ id: { in: ids } }, { aliases: { some: { OR: relevant } } }],
    },
    select: {
      id: true,
      status: true,
      locked: true,
      parentId: true,
      key: true,
      category: { select: { key: true, aisleOrder: true } },
      aliases: {
        where: { OR: [{ isPrimary: true }, ...relevant] },
        select: { name: true, lang: true, isPrimary: true },
      },
      conversions: { select: { unitId: true, gramsPerUnit: true } },
    },
  });
};
