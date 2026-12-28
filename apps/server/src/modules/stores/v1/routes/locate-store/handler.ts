import type { locateStore } from "@forkcast/core/contracts";
import type { SKaupatDirectory } from "../../../../../infra/adapters/stores/port";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { storeUnavailable } from "../../unavailable";

export const locateStoreHandler =
  (directory: SKaupatDirectory): RouteHandler<typeof locateStore> =>
  async ({ body }) => {
    try {
      return { item: await directory.locate(body.storeId, body.slug) };
    } catch {
      throw storeUnavailable();
    }
  };
