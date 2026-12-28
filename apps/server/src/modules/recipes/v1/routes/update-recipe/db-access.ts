import type { RecipeWrite } from "@forkcast/core/contracts";
import type { Database } from "../../../../../infra/db/port";
import { updateRecipeInTx } from "../../../exposed";

interface RecipeReplacement {
  readonly id: string;
  /** The version the client read. The write applies only if it is still current. */
  readonly version: number;
  readonly recipe: RecipeWrite;
  readonly now: Date;
}

/**
 * Replaces a personal recipe, preserving logical keys on surviving children, writing a revision
 * row and refreshing its search index row under compare-and-set on `version`.
 */
export const replaceRecipe = (db: Database, { id, version, recipe, now }: RecipeReplacement) =>
  db.prisma.$transaction((tx) =>
    updateRecipeInTx(tx, { id, version, recipe, now, revisionKind: "edit" }),
  );
