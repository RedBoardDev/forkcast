import {
  findStores,
  locateStore,
  searchStoreProducts,
  suggestStoreProducts,
} from "@forkcast/core/contracts";
import type { AppModule } from "../../app/deps";
import type { SKaupatDirectory, StorePort } from "../../infra/adapters/stores/port";
import { registerRoute } from "../../kit/routes/register-route";
import { findStoresHandler } from "./v1/routes/find-stores/handler";
import { locateStoreHandler } from "./v1/routes/locate-store/handler";
import { searchStoreHandler } from "./v1/routes/search-products/handler";
import { suggestProductsHandler } from "./v1/routes/suggest-products/handler";

export const createStoresModule =
  (grocer: StorePort & SKaupatDirectory): AppModule =>
  (app) => {
    registerRoute(app, findStores, findStoresHandler(grocer), {
      rateLimit: { max: 40, timeWindow: "1 minute" },
    });
    registerRoute(app, locateStore, locateStoreHandler(grocer), {
      rateLimit: { max: 30, timeWindow: "1 minute" },
    });
    registerRoute(app, suggestStoreProducts, suggestProductsHandler(grocer), {
      rateLimit: { max: 8, timeWindow: "1 minute" },
    });
    registerRoute(app, searchStoreProducts, searchStoreHandler(grocer), {
      rateLimit: { max: 20, timeWindow: "1 minute" },
    });
  };
