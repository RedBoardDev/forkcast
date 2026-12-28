import {
  createRecipe,
  deleteRecipe,
  getRecipe,
  getRecipeProvenance,
  listRecipes,
  updateRecipe,
} from "@forkcast/core/contracts";
import type { AppModule } from "../../app/deps";
import { registerRoute } from "../../kit/routes/register-route";
import { createRecipeHandler } from "./v1/routes/create-recipe/handler";
import { deleteRecipeHandler } from "./v1/routes/delete-recipe/handler";
import { getRecipeHandler } from "./v1/routes/get-recipe/handler";
import { getRecipeProvenanceHandler } from "./v1/routes/get-recipe-provenance/handler";
import { listRecipesHandler } from "./v1/routes/list-recipes/handler";
import { updateRecipeHandler } from "./v1/routes/update-recipe/handler";

export const recipesModule: AppModule = (app, deps) => {
  registerRoute(app, listRecipes, listRecipesHandler(deps));
  registerRoute(app, getRecipe, getRecipeHandler(deps));
  registerRoute(app, getRecipeProvenance, getRecipeProvenanceHandler(deps));
  registerRoute(app, createRecipe, createRecipeHandler(deps));
  registerRoute(app, updateRecipe, updateRecipeHandler(deps));
  registerRoute(app, deleteRecipe, deleteRecipeHandler(deps));
};
