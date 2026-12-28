import type { createRecipe } from "@forkcast/core/contracts";
import type { AppDeps } from "../../../../../app/deps";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { rejectUnknownReferences, toRecipeView } from "../../shared/recipe-store";
import { insertRecipe } from "./db-access";

export const createRecipeHandler =
  ({ db }: AppDeps): RouteHandler<typeof createRecipe> =>
  async (request) => {
    const row = await insertRecipe(db, { recipe: request.body }).catch(rejectUnknownReferences);
    return toRecipeView(row);
  };
