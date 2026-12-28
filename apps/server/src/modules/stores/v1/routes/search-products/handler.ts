import type { searchStoreProducts } from "@forkcast/core/contracts";
import type { StorePort } from "../../../../../infra/adapters/stores/port";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { storeUnavailable } from "../../unavailable";

export const searchStoreHandler =
  (grocer: StorePort): RouteHandler<typeof searchStoreProducts> =>
  async (request) => {
    try {
      const { query, storeId, refresh } = request.body;
      const result = refresh
        ? await grocer.search(query, storeId, { refresh })
        : await grocer.search(query, storeId);
      if (!storeId) return result;
      const items = result.items.filter((p) => p.source === "s-kaupat" && p.storeId === storeId);
      return { items, partial: result.partial || items.length !== result.items.length };
    } catch {
      throw storeUnavailable();
    }
  };
