import { CAPTURE_REASON_CODES, EVIDENCE_KINDS } from "@forkcast/core/contracts";
import type { AssetRef, Evidence } from "../../domain/evidence";
import { MEDIA_LIMITS } from "../../domain/media-policy";
import { expiredMedia, type NeedsInput, needsInput } from "../../domain/outcome";
import type { MediaResult } from "../media";
import type { CaptureSource } from "../source";

const MAX_CAPTURE_PHOTOS = MEDIA_LIMITS.image;

export const selectPhotos = (evidence: readonly Evidence[], replacing: boolean) => {
  const photos = evidence.filter((row) => row.kind === EVIDENCE_KINDS.IMAGE);
  const direct = photos.filter((row) => !replacing || row.inheritedFromId === null);
  if (direct.length > MAX_CAPTURE_PHOTOS) {
    return needsInput(
      CAPTURE_REASON_CODES.UNREADABLE_MEDIA,
      `At most ${MAX_CAPTURE_PHOTOS} photos can be processed in a single capture`,
    );
  }
  // Prefer new pages when replacing a full book scan, without changing upload order.
  const inherited = photos.filter(
    (row) => replacing && row.inheritedFromId !== null && row.asset !== null,
  );
  const skipped = inherited.slice(MAX_CAPTURE_PHOTOS - direct.length);
  return {
    kind: "selected" as const,
    skippedIds: new Set(skipped.map((row) => row.id)),
    warnings:
      skipped.length === 0
        ? []
        : ["Some older pages exceeded the ten-page limit. Check the original photos."],
  };
};

export interface PhotoProcessor {
  normalize(row: Evidence, asset: AssetRef): Promise<NeedsInput | null>;
}

export const imageSource: CaptureSource<Evidence, PhotoProcessor, Promise<MediaResult>> = {
  id: "image",
  rev: 1,
  async acquire(row, processor) {
    const asset = row.asset;
    if (asset === null) return expiredMedia("Image asset is no longer available");
    if (asset.thumbhash === null || asset.width === null || asset.height === null) {
      const problem = await processor.normalize(row, asset);
      if (problem) return problem;
    }
    return { kind: "acquired" };
  },
};
