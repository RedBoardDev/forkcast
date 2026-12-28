import {
  lookupShoppingIngredients,
  type RecipeView,
  type ShoppingIngredient,
} from "@forkcast/core/contracts";
import { queryOptions } from "@tanstack/react-query";
import type { ApiClient } from "../../lib/api/client";
import { lookupLine } from "./basket";

export const metadataOptions = (api: ApiClient, recipe: RecipeView | undefined) =>
  queryOptions({
    queryKey: ["shopping", "ingredients", api.baseUrl, recipe?.id, recipe?.version],
    enabled: !!recipe,
    retry: false,
    queryFn: async () => {
      const items: (ShoppingIngredient | null)[] = [];
      const lines = recipe?.groups.flatMap((g) => g.lines.map(lookupLine)) ?? [];
      for (let i = 0; i < lines.length; i += 200) {
        const response = await api.call(lookupShoppingIngredients, {
          body: { lines: lines.slice(i, i + 200), language: recipe?.language },
        });
        items.push(...response.items);
      }
      return items;
    },
  });
