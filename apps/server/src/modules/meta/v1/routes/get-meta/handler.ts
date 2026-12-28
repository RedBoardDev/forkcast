import { API_VERSION, ERROR_CODES, type Meta } from "@forkcast/core/contracts";
import { captureCapabilities } from "../../../../../app/capture-capabilities";
import type { AppDeps } from "../../../../../app/deps";
import { AppError } from "../../../../../kit/errors/app-error";
import { findInstanceId } from "./db-access";

const MIN_CLIENT_VERSION = "0.0.0";

export const getMetaHandler =
  ({ config, db, ai, transcription }: AppDeps) =>
  async (): Promise<Meta> => {
    const instanceId = await findInstanceId(db);
    if (instanceId === null) {
      throw new AppError({
        code: ERROR_CODES.NOT_READY,
        status: 503,
        message: "Instance row is missing: run the migrations",
      });
    }
    return {
      instanceId,
      instanceName: config.instanceName,
      publicUrl: config.publicUrl,
      serverVersion: config.version,
      apiVersion: API_VERSION,
      minClientVersion: MIN_CLIENT_VERSION,
      limits: { maxUploadMb: config.maxUploadMb },
      capabilities: captureCapabilities({ ai, transcription }),
    };
  };
