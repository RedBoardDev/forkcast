import {
  MAX_PRODUCT_NAME_SEARCHES,
  type StorePrice,
  type suggestStoreProducts,
} from "@forkcast/core/contracts";
import type { StorePort } from "../../../../../infra/adapters/stores/port";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { matchesName, suggestedProducts } from "../../s-kaupat-products";
import { storeUnavailable } from "../../unavailable";

type Suggestion = ReturnType<typeof suggestStoreProducts.response.parse>["items"][number];

export const suggestProductsHandler =
  (store: StorePort): RouteHandler<typeof suggestStoreProducts> =>
  async ({ body }) => {
    const ids = [...new Set(body.ingredientIds)];
    const offers = new Map<string, Suggestion>();
    const valid = (price: StorePrice) =>
      price.source === "s-kaupat" && (!body.storeId || price.storeId === body.storeId);
    let failed = 0;
    let attempted = 0;
    const deadline = Date.now() + 12000;
    const run = async (jobs: (() => Promise<void>)[]) => {
      let next = 0;
      const worker = async () => {
        while (next < jobs.length && Date.now() < deadline) {
          const job = jobs[next++];
          if (!job) break;
          attempted++;
          try {
            await job();
          } catch {
            failed++;
          }
        }
      };
      await Promise.all([worker(), worker()]);
    };
    const curated = ids.flatMap((ingredientId) => {
      const productId = suggestedProducts.get(ingredientId);
      if (!productId) return [];
      return [
        async () => {
          const price = await store.lookup(productId, body.storeId);
          if (price?.productId === productId && valid(price))
            offers.set(ingredientId, { ingredientId, price });
        },
      ];
    });
    await run(curated);
    // Only clients that can ask for confirmation send names. A word match is never a vetted SKU.
    const fallback = ids.flatMap((ingredientId) => {
      const name = body.finnishNames?.[ingredientId];
      if (!name || offers.has(ingredientId) || !/^[\p{L}][\p{L}\p{M}0-9 .’'-]*$/u.test(name))
        return [];
      return [
        async () => {
          const found = await store.search(name, body.storeId, { limit: 2 });
          const price = found.items.find((p) => valid(p) && matchesName(name, p));
          if (price) offers.set(ingredientId, { ingredientId, price, needsConfirmation: true });
        },
      ];
    });
    await run(fallback.slice(0, MAX_PRODUCT_NAME_SEARCHES));
    if (failed && failed === attempted) throw storeUnavailable();
    const items = ids.flatMap((id) => offers.get(id) ?? []);
    return { items, partial: items.length < (body.finnishNames ? ids.length : curated.length) };
  };
