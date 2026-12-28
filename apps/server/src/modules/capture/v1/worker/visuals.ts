import { EVIDENCE_KINDS } from "@forkcast/core/contracts";
import type { AiImagePart, AiMediaMode } from "../../../../infra/adapters/ai/port";
import { type AssetRef, type Evidence, isRecord } from "../domain/evidence";
import { expiredMedia } from "../domain/outcome";
import type { Acquisition } from "./acquire";
import type { ImageBytes } from "./media";

const timestamp = (timeMs: number): string => {
  const seconds = Math.max(0, Math.round(timeMs / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

// Frame ordinals start again at zero for every video. Keep each clip at its upload position.
const visualOrder = (rows: readonly Evidence[]) => {
  const frames = Map.groupBy(
    rows.filter((row) => row.kind === EVIDENCE_KINDS.FRAME),
    (row) => row.partKey,
  );
  const ordered: Evidence[] = [];
  for (const row of rows) {
    if (row.kind === EVIDENCE_KINDS.IMAGE) ordered.push(row);
    if (row.kind === EVIDENCE_KINDS.VIDEO) {
      const key = `${row.partKey}:frame`;
      ordered.push(...(frames.get(key) ?? []));
      frames.delete(key);
    }
  }
  for (const group of frames.values()) ordered.push(...group);
  return ordered;
};

export type LoadImage = (asset: AssetRef) => Promise<ImageBytes | null>;

export const collectVisuals = async (
  rows: readonly Evidence[],
  acquired: Acquisition,
  load: LoadImage,
) => {
  const images: AiImagePart[] = [];
  let pages = 0;
  let frames = 0;
  for (const row of visualOrder(rows)) {
    if (!row.asset || acquired.skippedImageIds.has(row.id)) continue;
    if (row.kind === EVIDENCE_KINDS.FRAME) {
      if (row.expiresAt !== null && row.expiresAt <= new Date()) continue;
      const image = await load(row.asset);
      if (!image) continue;
      const ms = isRecord(row.meta) && typeof row.meta.timeMs === "number" ? row.meta.timeMs : 0;
      images.push({ ...image, label: `Frame ${++frames} (${timestamp(ms)})` });
    } else {
      const image = await load(row.asset);
      if (!image) {
        if (acquired.replacing && row.inheritedFromId !== null) continue;
        return expiredMedia("Normalized photo asset is missing from storage");
      }
      images.push({ ...image, label: `Page ${++pages}` });
    }
  }
  const mediaMode: AiMediaMode = frames > 0 ? "video_frames" : pages > 0 ? "photo_pages" : "text";
  return { kind: "visuals" as const, images, mediaMode };
};
