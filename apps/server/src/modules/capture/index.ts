import multipart from "@fastify/multipart";
import {
  commitCapture,
  deleteCapture,
  getAsset,
  getCapture,
  getCaptureEvidence,
  listCaptures,
  putCapture,
  retryCapture,
  uploadCoverAsset,
} from "@forkcast/core/contracts";
import type { AppModule } from "../../app/deps";
import { registerRoute } from "../../kit/routes/register-route";
import { commitCaptureHandler } from "./v1/routes/commit-capture/handler";
import { deleteCaptureHandler } from "./v1/routes/delete-capture/handler";
import { getAssetHandler } from "./v1/routes/get-asset/handler";
import { getCaptureHandler } from "./v1/routes/get-capture/handler";
import { getCaptureEvidenceHandler } from "./v1/routes/get-capture-evidence/handler";
import { listCapturesHandler } from "./v1/routes/list-captures/handler";
import { putCaptureHandler } from "./v1/routes/put-capture/handler";
import { retryCaptureHandler } from "./v1/routes/retry-capture/handler";
import { uploadCoverAssetHandler } from "./v1/routes/upload-cover-asset/handler";

export const captureModule: AppModule = async (app, deps) => {
  await app.register(multipart, {
    limits: {
      fieldSize: 256 * 1024,
      fields: 10,
      files: 20,
      fileSize: deps.config.maxUploadMb * 1024 * 1024,
    },
  });

  registerRoute(app, putCapture, putCaptureHandler(deps));
  registerRoute(app, listCaptures, listCapturesHandler(deps));
  registerRoute(app, getCapture, getCaptureHandler(deps));
  registerRoute(app, getCaptureEvidence, getCaptureEvidenceHandler(deps));
  registerRoute(app, retryCapture, retryCaptureHandler(deps));
  registerRoute(app, deleteCapture, deleteCaptureHandler(deps));
  registerRoute(app, commitCapture, commitCaptureHandler(deps));
  registerRoute(app, getAsset, getAssetHandler(deps));
  registerRoute(app, uploadCoverAsset, uploadCoverAssetHandler(deps));
};
