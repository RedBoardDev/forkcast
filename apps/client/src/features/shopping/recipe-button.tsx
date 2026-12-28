import type { RecipeView, Unit } from "@forkcast/core/contracts";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useApi } from "../../lib/api/session";
import { usePreferences } from "../../lib/preferences";
import { Button } from "../../ui";
import { emptyBasket, recipeSource, summarize } from "./basket";
import { money } from "./display";
import { metadataOptions } from "./lookup";
import { useBasket } from "./store";

export function RecipeCostButton({
  recipe,
  servings,
  units,
}: {
  recipe: RecipeView;
  servings: number | null;
  units: ReadonlyMap<string, Unit> | undefined;
}) {
  const api = useApi();
  const router = useRouter();
  const { basket } = useBasket();
  const includeOptional = usePreferences((s) => s.includeOptional);
  const known = Object.keys(basket.prices).length > 0;
  const metadata = useQuery({ ...metadataOptions(api, recipe), enabled: known });
  let label = "Coût et courses";
  if (known) {
    const source = recipeSource(recipe, servings, metadata.data ?? []);
    if (!includeOptional) source.lines = source.lines.filter((l) => !l.optional);
    const costs = summarize({
      ...emptyBasket(),
      sources: [source],
      units: units ? [...units.values()] : basket.units,
      prices: basket.prices,
      adjustments: basket.adjustments,
    });
    if (costs.items.length > costs.unpricedCount)
      label += ` · ${money(costs.costCents)}${costs.unpricedCount ? " (partiel)" : ""}`;
  }
  return (
    <Button
      icon="cart"
      variant="secondary"
      label={label}
      onPress={() =>
        router.push({
          pathname: "/courses",
          params: { recipeId: recipe.id, ...(servings ? { servings: String(servings) } : {}) },
        })
      }
    />
  );
}
