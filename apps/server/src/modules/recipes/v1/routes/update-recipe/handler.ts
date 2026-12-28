import { ERROR_CODES, type updateRecipe } from "@forkcast/core/contracts";
import type { AppDeps } from "../../../../../app/deps";
import { AppError } from "../../../../../kit/errors/app-error";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { recipeNotFound, rejectUnknownReferences, toRecipeView } from "../../shared/recipe-store";
import { replaceRecipe } from "./db-access";

export const updateRecipeHandler =
  ({ db }: AppDeps): RouteHandler<typeof updateRecipe> =>
  async (request) => {
    const { version, ...recipe } = request.body;
    const result = await replaceRecipe(db, {
      id: request.params.id,
      version,
      recipe,
      now: new Date(),
    }).catch(rejectUnknownReferences);
    if (result.status === "missing") throw recipeNotFound();
    if (result.status === "conflict") {
      throw new AppError({
        code: ERROR_CODES.VERSION_CONFLICT,
        status: 409,
        message: "The recipe changed since it was read; reload it and retry",
      });
    }
    return toRecipeView(result.row);
  };
