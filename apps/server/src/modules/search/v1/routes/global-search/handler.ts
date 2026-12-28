import type { globalSearch } from "@forkcast/core/contracts";
import type { AppDeps } from "../../../../../app/deps";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { runGlobalSearch } from "../../engine/search-db-access";

export const globalSearchHandler =
  ({ db }: AppDeps): RouteHandler<typeof globalSearch> =>
  async (request) =>
    runGlobalSearch(db, request.query);
