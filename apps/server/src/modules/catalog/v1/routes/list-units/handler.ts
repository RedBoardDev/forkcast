import type { listUnits } from "@forkcast/core/contracts";
import type { AppDeps } from "../../../../../app/deps";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { findUnits } from "./db-access";

export const listUnitsHandler =
  ({ db }: AppDeps): RouteHandler<typeof listUnits> =>
  async () => ({
    items: await findUnits(db),
    nextCursor: null,
  });
