import { ERROR_CODES, type uploadCoverAsset } from "@forkcast/core/contracts";
import type { AppDeps } from "../../../../../app/deps";
import { AppError } from "../../../../../kit/errors/app-error";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { normalizeAndPersistImageAsset } from "../../shared/image-assets";

const MAX_COVER_IMAGE_BYTES = 25 * 1024 * 1024;

const ALLOWED_COVER_MIMES: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

export const uploadCoverAssetHandler =
  (deps: AppDeps): RouteHandler<typeof uploadCoverAsset> =>
  async (request) => {
    if (!request.isMultipart()) {
      throw new AppError({
        code: ERROR_CODES.VALIDATION,
        status: 400,
        message: "POST /v1/assets/cover requires multipart/form-data",
      });
    }

    const maxBytes = Math.min(deps.config.maxUploadMb * 1024 * 1024, MAX_COVER_IMAGE_BYTES);
    let imageBuffer: Buffer | null = null;

    for await (const part of request.parts()) {
      if (part.type !== "file") continue;

      if (imageBuffer !== null) {
        part.file.resume();
        throw new AppError({
          code: ERROR_CODES.VALIDATION,
          status: 400,
          message: "POST /v1/assets/cover accepts a single image file",
        });
      }

      const mime = part.mimetype.toLowerCase().split(";")[0]?.trim() ?? "";
      if (!ALLOWED_COVER_MIMES.has(mime)) {
        part.file.resume();
        throw new AppError({
          code: ERROR_CODES.UNSUPPORTED_FILE,
          status: 422,
          message: `Unsupported cover image MIME type: ${part.mimetype}`,
        });
      }

      const chunks: Buffer[] = [];
      let total = 0;
      for await (const chunk of part.file) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        total += buf.byteLength;
        if (total > maxBytes) {
          throw new AppError({
            code: ERROR_CODES.CAPTURE_TOO_LARGE,
            status: 413,
            message: `Cover image exceeds maximum allowed size (${maxBytes} bytes)`,
          });
        }
        chunks.push(buf);
      }

      if (part.file.truncated) {
        throw new AppError({
          code: ERROR_CODES.CAPTURE_TOO_LARGE,
          status: 413,
          message: "Cover image exceeded the upload limit",
        });
      }
      if (total === 0) {
        throw new AppError({
          code: ERROR_CODES.VALIDATION,
          status: 400,
          message: "Uploaded cover image is empty",
        });
      }

      imageBuffer = Buffer.concat(chunks);
    }

    if (imageBuffer === null) {
      throw new AppError({
        code: ERROR_CODES.VALIDATION,
        status: 400,
        message: "Missing image file part",
      });
    }

    const coverLeaseUntil = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const persisted = await normalizeAndPersistImageAsset(
      {
        db: deps.db,
        storage: deps.storage,
        imageProcessor: deps.imageProcessor,
        maxFileBytes: maxBytes,
      },
      imageBuffer,
      { expiresAt: null, coverLeaseUntil },
    );

    return {
      id: persisted.id,
      width: persisted.width,
      height: persisted.height,
      thumbhash: persisted.thumbhash,
      mimeType: persisted.mimeType,
      bytes: persisted.bytes,
    };
  };
