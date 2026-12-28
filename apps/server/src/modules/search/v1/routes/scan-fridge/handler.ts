import { ERROR_CODES, type scanFridge } from "@forkcast/core/contracts";
import type { AppDeps } from "../../../../../app/deps";
import type { FridgeVisionPort } from "../../../../../infra/adapters/ai/port";
import { AppError } from "../../../../../kit/errors/app-error";
import type { RouteHandler } from "../../../../../kit/routes/register-route";

const invalid = () =>
  new AppError({
    code: ERROR_CODES.VALIDATION,
    status: 400,
    message: "Expected a single fridge photo",
  });
const unavailable = () =>
  new AppError({
    code: ERROR_CODES.PROVIDER_UNAVAILABLE,
    status: 503,
    message: "Fridge photo analysis unavailable",
  });

export const scanFridgeHandler =
  (
    { imageProcessor }: Pick<AppDeps, "imageProcessor">,
    vision: FridgeVisionPort,
  ): RouteHandler<typeof scanFridge> =>
  async (request) => {
    if (!vision.enabled) throw unavailable();
    if (!request.isMultipart()) throw invalid();
    let buffer: Buffer | null = null;
    for await (const part of request.parts()) {
      if (part.type !== "file" || part.fieldname !== "file" || buffer !== null) throw invalid();
      if (
        !["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"].includes(
          part.mimetype,
        )
      ) {
        part.file.resume();
        throw new AppError({
          code: ERROR_CODES.UNSUPPORTED_FILE,
          status: 422,
          message: "Unsupported photo format",
        });
      }
      buffer = await part.toBuffer();
      if (part.file.truncated)
        throw new AppError({
          code: ERROR_CODES.PAYLOAD_TOO_LARGE,
          status: 413,
          message: "Photo exceeds the upload limit",
        });
    }
    if (!buffer?.length) throw invalid();
    const image = await imageProcessor.normalizeImage(buffer);
    request.signal.throwIfAborted();
    try {
      return await vision.scan({ data: image.buffer, mimeType: image.mimeType }, request.signal);
    } catch {
      request.signal.throwIfAborted();
      throw unavailable();
    }
  };
