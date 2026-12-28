import type { Prisma } from "../../../../../infra/db/generated/client";

export const loadCatalogIngredients = async (tx: Prisma.TransactionClient) => {
  const rows = await tx.ingredient.findMany({
    where: { status: { not: "deprecated" } },
    select: {
      id: true,
      key: true,
      origin: true,
      status: true,
      locked: true,
      parentId: true,
      idf: true,
      category: { select: { key: true } },
      aliases: { select: { lang: true, name: true, nameNorm: true, isPrimary: true } },
    },
  });
  return rows.map(({ category, ...row }) => ({ ...row, categoryKey: category?.key ?? null }));
};
