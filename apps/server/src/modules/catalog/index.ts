import {
  listUnits,
  lookupShoppingIngredients,
  matchIngredients,
  rememberIngredient,
} from "@forkcast/core/contracts";
import type { AppModule } from "../../app/deps";
import { registerRoute } from "../../kit/routes/register-route";
import { listUnitsHandler } from "./v1/routes/list-units/handler";
import { shoppingIngredientsHandler } from "./v1/routes/lookup-shopping-ingredients/handler";
import { matchIngredientsHandler } from "./v1/routes/match-ingredients/handler";
import { rememberIngredientHandler } from "./v1/routes/remember-ingredient/handler";

export const catalogModule: AppModule = (app, deps) => {
  registerRoute(app, lookupShoppingIngredients, shoppingIngredientsHandler(deps));
  registerRoute(app, listUnits, listUnitsHandler(deps));
  registerRoute(app, matchIngredients, matchIngredientsHandler(deps));
  registerRoute(app, rememberIngredient, rememberIngredientHandler(deps), {
    rateLimit: { max: 30, timeWindow: "1 minute" },
  });
};
