import { ERROR_CODES, type getAsset } from "@forkcast/core/contracts";
import type { AppDeps } from "../../../../../app/deps";
import { AppError } from "../../../../../kit/errors/app-error";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { findAuthorizedAsset } from "./db-access";

const assetNotFound = (): AppError =>
  new AppError({ code: ERROR_CODES.NOT_FOUND, status: 404, message: "Asset not found" });

export const getAssetHandler =
  ({ db, storage }: AppDeps): RouteHandler<typeof getAsset> =>
  async (request) => {
    const asset = await findAuthorizedAsset(
      db,
      request.params.id,
      new Date(),
      request.query.variant,
    );
    if (asset === null) throw assetNotFound();

    const fileStat = await storage.stat(asset.storageKey);
    if (fileStat === null) throw assetNotFound();

    const etag = `W/"${asset.sha256}"`;
    if (request.headers["if-none-match"] === etag) {
      return {
        status: 304,
        contentType: asset.mimeType,
        etag,
        cacheControl: "private, no-cache",
        body: null,
      };
    }

    return {
      status: 200,
      contentType: asset.mimeType,
      contentLength: fileStat.bytes,
      etag,
      cacheControl: "private, no-cache",
      body: storage.openReadStream(asset.storageKey),
    };
  };
