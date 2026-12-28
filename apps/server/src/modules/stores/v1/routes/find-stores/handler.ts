import type { findStores } from "@forkcast/core/contracts";
import type { SKaupatDirectory } from "../../../../../infra/adapters/stores/port";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { storeUnavailable } from "../../unavailable";

export const findStoresHandler =
  (directory: SKaupatDirectory): RouteHandler<typeof findStores> =>
  async ({ body }) => {
    try {
      return await directory.find(body.query, body.chain);
    } catch {
      throw storeUnavailable();
    }
  };
