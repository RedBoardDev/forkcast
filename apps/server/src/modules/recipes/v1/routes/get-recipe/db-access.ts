import type { Database } from "../../../../../infra/db/port";
import { RECIPE_VIEW_INCLUDE } from "../../shared/recipe-store";

/** A recipe that is not in the trash, with its children in display order. */
export const findRecipe = (db: Database, id: string) =>
  db.prisma.recipe.findFirst({ where: { id, deletedAt: null }, include: RECIPE_VIEW_INCLUDE });
