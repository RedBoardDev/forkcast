import { buffer } from "node:stream/consumers";
import { CAPTURE_REASON_CODES } from "@forkcast/core/contracts";
import type { Prisma } from "../../../../../infra/db/generated/client";
import { AppError } from "../../../../../kit/errors/app-error";
import { isRecord } from "../../domain/evidence";
import { expiredMedia, needsInput } from "../../domain/outcome";
import { normalizeAndPersistImageAsset } from "../../shared/image-assets";
import type { PhotoProcessor } from "../../sources/image/acquire";
import type { ImageBytes } from "../media";
import { checkCurrent, type Fence, lockCurrent } from "./attempt";

export const photoProcessor = (
  deps: Parameters<typeof normalizeAndPersistImageAsset>[0],
  fence: Fence,
  remember: (id: string, image: ImageBytes) => void,
): PhotoProcessor => ({
  async normalize(row, asset) {
    if (!(await deps.storage.stat(asset.storageKey)))
      return expiredMedia("Image file is missing from storage");
    await checkCurrent(deps.db, fence);
    const raw = await buffer(deps.storage.openReadStream(asset.storageKey));
    try {
      const image = await normalizeAndPersistImageAsset(deps, raw, {
        onPersist: async (tx, normalized) => {
          await lockCurrent(tx, fence);
          const meta = isRecord(row.meta) ? row.meta : {};
          await tx.captureEvidence.update({
            where: { id: row.id },
            data: {
              assetId: normalized.id,
              meta: {
                ...meta,
                mimeType: normalized.mimeType,
                bytes: normalized.bytes,
                width: normalized.width,
                height: normalized.height,
                thumbhash: normalized.thumbhash,
                normalized: true,
              } as Prisma.InputJsonValue,
            },
          });
        },
      });
      remember(image.id, { data: image.normalizedBuffer, mimeType: image.mimeType });
      return null;
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      return needsInput(CAPTURE_REASON_CODES.UNREADABLE_MEDIA, error.message);
    }
  },
});
