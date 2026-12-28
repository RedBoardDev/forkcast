import type { Database } from "../../../../../infra/db/port";
import { removeRecipeFromSearchInTx } from "../../../../search/exposed";

/** Moves a personal recipe to the trash and removes its search index row atomically. */
export const trashRecipe = (db: Database, id: string, now: Date): Promise<boolean> =>
  db.prisma.$transaction(async (tx) => {
    const { count } = await tx.recipe.updateMany({
      where: { id, deletedAt: null, scope: "personal" },
      data: { deletedAt: now },
    });
    if (count === 0) return false;
    await removeRecipeFromSearchInTx(tx, id);
    return true;
  });
