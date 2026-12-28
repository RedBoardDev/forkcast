import { Readable } from "node:stream";
import { EVIDENCE_KINDS } from "@forkcast/core/contracts";
import type { ExtractedVideoFrame } from "../../../../../infra/adapters/media/port";
import type { StagedBlob, StoragePort } from "../../../../../infra/adapters/storage/port";
import type { Database } from "../../../../../infra/db/port";
import type { Evidence } from "../../domain/evidence";
import type { VideoFrames } from "../../sources/media";
import type { ImageBytes } from "../media";
import { checkCurrent, type Fence, lockCurrent } from "./attempt";

export const setVideoExpiry = (db: Database, fence: Fence, row: Evidence, expiresAt: Date) =>
  db.prisma.$transaction(async (tx) => {
    await lockCurrent(tx, fence);
    await tx.captureEvidence.update({ where: { id: row.id }, data: { expiresAt } });
  });

export const frameWriter =
  (
    db: Database,
    storage: Pick<StoragePort, "stageStream">,
    maxFileBytes: number,
    fence: Fence,
    remember: (id: string, image: ImageBytes) => void,
  ) =>
  async (row: Evidence, { video, expiresAt }: VideoFrames) => {
    if (!row.asset) throw new Error("Missing video asset");
    const assetId = row.asset.id;
    const partKey = `${row.partKey}:frame`;
    await using staged = new AsyncDisposableStack();
    const frames: { ordinal: number; frame: ExtractedVideoFrame; blob: StagedBlob }[] = [];
    for (const [ordinal, frame] of video.frames.entries()) {
      fence.signal?.throwIfAborted();
      const blob = staged.use(
        await storage.stageStream(Readable.from([frame.buffer]), maxFileBytes),
      );
      frames.push({ ordinal, frame, blob });
    }

    await checkCurrent(db, fence);
    const hashes = [...new Set(frames.map((item) => item.blob.sha256))].sort();
    await db.prisma.$transaction(async (tx) => {
      for (const hash of hashes) {
        const key = `forkcast_asset_${hash}`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
      }
      await lockCurrent(tx, fence);
      await tx.asset.update({
        where: { id: assetId },
        data: { durationMs: video.durationMs, width: video.width, height: video.height },
      });
      await tx.captureEvidence.deleteMany({
        where: {
          captureId: fence.id,
          kind: EVIDENCE_KINDS.FRAME,
          partKey,
          ordinal: { gte: frames.length },
        },
      });
      for (const { ordinal, frame, blob } of frames) {
        const { width, height, mimeType, timeMs } = frame;
        const asset = await tx.asset.upsert({
          where: { sha256: blob.sha256 },
          update: { width, height },
          create: {
            sha256: blob.sha256,
            mimeType,
            bytes: blob.bytes,
            storageKey: blob.storageKey,
            width,
            height,
            expiresAt,
          },
          select: { id: true, expiresAt: true },
        });
        // A deduplicated permanent photo must never acquire a frame's expiry.
        if (asset.expiresAt !== null && asset.expiresAt < expiresAt) {
          await tx.asset.update({ where: { id: asset.id }, data: { expiresAt } });
        }
        const identity = { captureId: fence.id, partKey, ordinal, kind: EVIDENCE_KINDS.FRAME };
        const data = {
          assetId: asset.id,
          expiresAt,
          meta: { timeMs, width, height, mimeType, totalFrames: frames.length },
        };
        await tx.captureEvidence.upsert({
          where: { captureId_partKey_ordinal_kind: identity },
          update: data,
          create: { ...identity, role: "video_keyframe", ...data },
        });
        remember(asset.id, { data: frame.buffer, mimeType });
      }
      for (const { blob } of frames) {
        fence.signal?.throwIfAborted();
        await blob.publish();
      }
    });
  };
