import type { deleteRecipe } from "@forkcast/core/contracts";
import type { AppDeps } from "../../../../../app/deps";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { recipeNotFound } from "../../shared/recipe-store";
import { trashRecipe } from "./db-access";

export const deleteRecipeHandler =
  ({ db }: AppDeps): RouteHandler<typeof deleteRecipe> =>
  async (request) => {
    if (!(await trashRecipe(db, request.params.id, new Date()))) throw recipeNotFound();
  };
