import type { deleteCapture } from "@forkcast/core/contracts";
import type { AppDeps } from "../../../../../app/deps";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { discardCaptureInTx } from "./db-access";

export const deleteCaptureHandler =
  ({ db }: AppDeps): RouteHandler<typeof deleteCapture> =>
  async (request) => {
    await discardCaptureInTx(db, request.params.id);
  };
