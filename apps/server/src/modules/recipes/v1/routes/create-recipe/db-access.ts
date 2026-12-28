import type { RecipeWrite } from "@forkcast/core/contracts";
import type { Database } from "../../../../../infra/db/port";
import { writeRecipeInTx } from "../../../exposed";

interface NewRecipe {
  readonly recipe: RecipeWrite;
  /** Set by seeds that need a stable id; the database generates one otherwise. */
  readonly id?: string;
}

/** Writes a personal recipe with its groups, lines, steps, revision and search index row in one transaction. */
export const insertRecipe = (db: Database, { recipe, id }: NewRecipe) =>
  db.prisma.$transaction((tx) => writeRecipeInTx(tx, { recipe, id, revisionKind: "create" }));
