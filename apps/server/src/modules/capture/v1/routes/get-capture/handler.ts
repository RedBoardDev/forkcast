import type { getCapture } from "@forkcast/core/contracts";
import type { AppDeps } from "../../../../../app/deps";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { captureNotFound, toCaptureDetail } from "../../shared/capture-view";
import { findCaptureDetail } from "./db-access";

export const getCaptureHandler =
  ({ db }: AppDeps): RouteHandler<typeof getCapture> =>
  async (request) => {
    const row = await findCaptureDetail(db, request.params.id);
    if (row === null) throw captureNotFound();
    return toCaptureDetail(row);
  };
