import { ERROR_CODES, type rememberIngredient } from "@forkcast/core/contracts";
import { canRememberIngredientName, ingredientRequiresReview } from "@forkcast/core/domain";
import type { AppDeps } from "../../../../../app/deps";
import { AppError } from "../../../../../kit/errors/app-error";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { invalidateCatalog } from "../../shared/catalog-index";
import { rememberName } from "./db-access";

export const rememberIngredientHandler =
  ({ db }: Pick<AppDeps, "db">): RouteHandler<typeof rememberIngredient> =>
  async ({ body }) => {
    if (
      !canRememberIngredientName(body.name) ||
      (body.ingredientId && ingredientRequiresReview(body.name))
    ) {
      throw new AppError({
        code: ERROR_CODES.VALIDATION,
        status: 400,
        message: "Use a single ingredient name without substitutions or restrictions",
      });
    }
    const food = await rememberName(db, body);
    if (food === "conflict")
      throw new AppError({
        code: ERROR_CODES.CONFLICT,
        status: 409,
        message: "This ingredient name is already assigned",
      });
    if (food === "missing")
      throw new AppError({
        code: ERROR_CODES.NOT_FOUND,
        status: 404,
        message: "Ingredient not found",
      });
    invalidateCatalog(db);
    return {
      id: food.id,
      key: food.key,
      label:
        food.aliases.find((a) => a.lang === body.lang)?.name ?? food.aliases[0]?.name ?? body.name,
      categoryKey: food.category?.key ?? null,
      score: 1,
      exact: true,
    };
  };
