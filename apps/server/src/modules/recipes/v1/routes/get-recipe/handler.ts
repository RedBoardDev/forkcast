import type { getRecipe } from "@forkcast/core/contracts";
import type { AppDeps } from "../../../../../app/deps";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { recipeNotFound, toRecipeView } from "../../shared/recipe-store";
import { findRecipe } from "./db-access";

export const getRecipeHandler =
  ({ db }: AppDeps): RouteHandler<typeof getRecipe> =>
  async (request) => {
    const row = await findRecipe(db, request.params.id);
    if (row === null) throw recipeNotFound();
    return toRecipeView(row);
  };
