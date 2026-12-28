import { type PantryNeed, type searchPantry, unitSchema } from "@forkcast/core/contracts";
import { createPantryMatcher, pantryScore } from "@forkcast/core/domain";
import type { AppDeps } from "../../../../../app/deps";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { loadSearchCatalog } from "../../engine/indexer";
import {
  hydrateRecipeSummaries,
  publicIntent,
  searchRankedRecipeIds,
} from "../../engine/search-db-access";
import { findPantryMeasures, findPantryRecipes } from "./db-access";

interface Hit {
  id: string;
  needs: PantryNeed[];
  score: number;
  rank: number;
}
const batchSize = 128;
export const searchPantryHandler =
  ({ db }: Pick<AppDeps, "db">): RouteHandler<typeof searchPantry> =>
  async ({ body }) => {
    const { pantry, limit, readyOnly, ...filters } = body;
    const [catalog, measures] = await Promise.all([
      loadSearchCatalog(db, body.lang),
      findPantryMeasures(db),
    ]);
    const { ids, parsed } = await searchRankedRecipeIds(db, { ...filters, limit: null }, catalog);
    const match = createPantryMatcher(
      pantry,
      catalog,
      measures.map((row) => unitSchema.parse({ ...row, aliases: [] })),
      measures.flatMap((row) => row.conversions),
    );
    const top: Hit[] = [];
    for (let offset = 0; offset < ids.length; offset += batchSize) {
      const batch = ids.slice(offset, offset + batchSize);
      const recipes = await findPantryRecipes(db, batch);
      for (const recipe of recipes) {
        const needs = match({
          servings: recipe.servings,
          lines: recipe.lines.map((line) => ({
            ...line,
            name: line.nameText.trim() || line.rawText,
            estimated: line.qtyOrigin === "estimated",
            quantityMin: line.quantityMin?.toNumber() ?? null,
            quantityMax: line.quantityMax?.toNumber() ?? null,
            packSize: line.packSize?.toNumber() ?? null,
          })),
        });
        const score = pantryScore(needs, readyOnly);
        if (score !== null)
          top.push({ id: recipe.id, needs, score, rank: offset + batch.indexOf(recipe.id) });
      }
      top.sort((a, b) => b.score - a.score || a.rank - b.rank);
      if (top.length > limit) top.length = limit;
    }
    const recipes = await hydrateRecipeSummaries(
      db,
      top.map((h) => h.id),
    );
    const visible = new Set(recipes.map((r) => r.id));
    return {
      recipes,
      coverage: Object.fromEntries(
        top.filter((h) => visible.has(h.id)).map((h) => [h.id, h.needs]),
      ),
      parsedIntent: publicIntent(parsed),
      tags: [],
      collections: [],
      ingredients: [],
    };
  };
