import {
  MAX_PRODUCT_NAME_SEARCHES,
  type SKaupatStore,
  suggestStoreProducts,
} from "@forkcast/core/contracts";
import type { ApiClient } from "../../lib/api/client";
import type { BasketSummary } from "./basket";
import { acceptsOffer } from "./profile";

export const suggestionRequest = (list: BasketSummary) => {
  const names = new Map<string, string>();
  for (const item of list.items) {
    if (item.price || !item.ingredientId || item.quantity === null || item.home) continue;
    names.set(item.ingredientId, item.ingredient?.finnishName?.trim() ?? "");
  }
  return { ids: [...names.keys()], names };
};

export const loadSuggestions = async (
  api: Pick<ApiClient, "call">,
  store: SKaupatStore | null,
  { ids, names }: ReturnType<typeof suggestionRequest>,
  signal: AbortSignal,
) => {
  const items: ReturnType<typeof suggestStoreProducts.response.parse>["items"] = [];
  let partial = false;
  for (let index = 0; index < ids.length; index += MAX_PRODUCT_NAME_SEARCHES) {
    if (signal.aborted) break;
    const ingredientIds = ids.slice(index, index + MAX_PRODUCT_NAME_SEARCHES);
    const finnishNames = Object.fromEntries(
      ingredientIds.flatMap((id) => {
        const name = names.get(id);
        return name && name.length >= 2 && name.length <= 100 ? [[id, name]] : [];
      }),
    );
    try {
      const data = await api.call(suggestStoreProducts, {
        body: { storeId: store?.id, ingredientIds, finnishNames },
      });
      const result = suggestStoreProducts.response.parse(data);
      const accepted = result.items.filter(
        (i) => ingredientIds.includes(i.ingredientId) && acceptsOffer(store, i.price),
      );
      items.push(...accepted);
      partial ||= result.partial || accepted.length !== result.items.length;
    } catch (error) {
      if (items.length === 0) throw error;
      partial = true;
      break;
    }
  }
  return { items, partial: partial || signal.aborted };
};
