import type { retryCapture } from "@forkcast/core/contracts";
import type { AppDeps } from "../../../../../app/deps";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { toCaptureSummary } from "../../shared/capture-view";
import { retryCaptureInTx } from "./db-access";

export const retryCaptureHandler =
  ({ db, captureQueue }: AppDeps): RouteHandler<typeof retryCapture> =>
  async (request) => {
    const updated = await retryCaptureInTx(db, {
      id: request.params.id,
      expectedRunNo: request.body.expectedRunNo,
      allowDuplicate: request.body.allowDuplicate,
      captureQueue,
    });
    return toCaptureSummary(updated);
  };
