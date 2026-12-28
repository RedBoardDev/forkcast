import { ERROR_CODES, type matchIngredients } from "@forkcast/core/contracts";
import type { AppDeps } from "../../../../../app/deps";
import { AppError } from "../../../../../kit/errors/app-error";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { matchIngredientLines } from "../../shared/match-lines";

export const matchIngredientsHandler =
  ({ db }: AppDeps): RouteHandler<typeof matchIngredients> =>
  async (request) => {
    if (request.body.lines.some((line) => line.trim() === "")) {
      throw new AppError({
        code: ERROR_CODES.VALIDATION,
        status: 400,
        message: "Ingredient lines cannot be blank",
      });
    }
    const items = await matchIngredientLines(db, {
      lines: request.body.lines,
      language: request.body.language,
    });
    return { items };
  };
