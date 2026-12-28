import { Readable } from "node:stream";
import type {
  GeneratedImageVariant,
  ImageProcessorPort,
} from "../../../../infra/adapters/media/port";
import type { StagedBlob, StoragePort } from "../../../../infra/adapters/storage/port";
import type { Prisma } from "../../../../infra/db/generated/client";
import type { Database } from "../../../../infra/db/port";

export interface PersistedImageAsset {
  readonly id: string;
  readonly sha256: string;
  readonly mimeType: "image/jpeg" | "image/png";
  readonly bytes: number;
  readonly storageKey: string;
  readonly width: number;
  readonly height: number;
  readonly thumbhash: string;
  readonly normalizedBuffer: Buffer;
}

/**
 * Normalizes a raw uploaded image (EXIF orient + strip, sRGB, <=2048px, ThumbHash),
 * generates `thumb` (320px) and `card` (960px) variants, writes content-addressed blobs
 * to StoragePort, and atomically records `asset` + `asset_variant` rows in Postgres under
 * per-content advisory locks so concurrent uploads and GC never race on shared blobs.
 */
export const normalizeAndPersistImageAsset = async (
  deps: {
    readonly db: Database;
    readonly storage: StoragePort;
    readonly imageProcessor: ImageProcessorPort;
    readonly maxFileBytes: number;
  },
  rawBuffer: Buffer,
  options?: {
    readonly expiresAt?: Date | null | undefined;
    readonly coverLeaseUntil?: Date | null | undefined;
    readonly onPersist?: (
      tx: Prisma.TransactionClient,
      asset: PersistedImageAsset,
    ) => Promise<void>;
  },
): Promise<PersistedImageAsset> => {
  const normalized = await deps.imageProcessor.normalizeImage(rawBuffer);
  const variants = await deps.imageProcessor.generateVariants(normalized.buffer);

  await using staged = new AsyncDisposableStack();
  const mainBlob = staged.use(
    await deps.storage.stageStream(Readable.from([normalized.buffer]), deps.maxFileBytes),
  );

  const storedVariants: {
    readonly variant: GeneratedImageVariant;
    readonly blob: StagedBlob;
  }[] = [];
  for (const variant of variants) {
    const blob = staged.use(
      await deps.storage.stageStream(Readable.from([variant.buffer]), deps.maxFileBytes),
    );
    storedVariants.push({ variant, blob });
  }

  const expiresAt = options?.expiresAt ?? null;
  const coverLeaseUntil = options?.coverLeaseUntil;

  // Lock all involved SHA-256 keys in deterministic sorted order to prevent deadlocks with GC.
  const lockShas = [
    ...new Set([mainBlob.sha256, ...storedVariants.map((item) => item.blob.sha256)]),
  ].sort();

  return await deps.db.prisma.$transaction(async (tx) => {
    for (const sha of lockShas) {
      const lockKey = `forkcast_asset_${sha}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
    }

    const parent = await tx.asset.upsert({
      where: { sha256: mainBlob.sha256 },
      update: {
        width: normalized.width,
        height: normalized.height,
        thumbhash: normalized.thumbhash,
        ...(expiresAt === null ? { expiresAt: null } : {}),
        ...(coverLeaseUntil !== undefined ? { coverLeaseUntil } : {}),
      },
      create: {
        sha256: mainBlob.sha256,
        mimeType: normalized.mimeType,
        bytes: mainBlob.bytes,
        storageKey: mainBlob.storageKey,
        width: normalized.width,
        height: normalized.height,
        thumbhash: normalized.thumbhash,
        expiresAt,
        ...(coverLeaseUntil !== undefined ? { coverLeaseUntil } : {}),
      },
      select: { id: true },
    });

    for (const item of storedVariants) {
      const child = await tx.asset.upsert({
        where: { sha256: item.blob.sha256 },
        update: {
          width: item.variant.width,
          height: item.variant.height,
          ...(expiresAt === null ? { expiresAt: null } : {}),
          ...(coverLeaseUntil !== undefined ? { coverLeaseUntil } : {}),
        },
        create: {
          sha256: item.blob.sha256,
          mimeType: item.variant.mimeType,
          bytes: item.blob.bytes,
          storageKey: item.blob.storageKey,
          width: item.variant.width,
          height: item.variant.height,
          expiresAt,
          ...(coverLeaseUntil !== undefined ? { coverLeaseUntil } : {}),
        },
        select: { id: true },
      });

      await tx.assetVariant.upsert({
        where: {
          parentId_variant_transformRev: {
            parentId: parent.id,
            variant: item.variant.variant,
            transformRev: item.variant.transformRev,
          },
        },
        update: { childId: child.id },
        create: {
          parentId: parent.id,
          variant: item.variant.variant,
          transformRev: item.variant.transformRev,
          childId: child.id,
        },
      });
    }

    const persisted: PersistedImageAsset = {
      id: parent.id,
      sha256: mainBlob.sha256,
      mimeType: normalized.mimeType,
      bytes: mainBlob.bytes,
      storageKey: mainBlob.storageKey,
      width: normalized.width,
      height: normalized.height,
      thumbhash: normalized.thumbhash,
      normalizedBuffer: normalized.buffer,
    };
    await options?.onPersist?.(tx, persisted);
    await mainBlob.publish();
    for (const { blob } of storedVariants) await blob.publish();
    return persisted;
  });
};
