import { CAPTURE_STATUSES } from "@forkcast/core/contracts";
import type { StoragePort } from "../../../../infra/adapters/storage/port";
import { Prisma } from "../../../../infra/db/generated/client";
import type { Database } from "../../../../infra/db/port";

const DEFAULT_GRACE_PERIOD_HOURS = 24;
const DEFAULT_TERMINAL_RETENTION_DAYS = 90;

const TERMINAL_CAPTURE_STATUSES = [CAPTURE_STATUSES.COMMITTED, CAPTURE_STATUSES.DISCARDED] as const;

export interface CaptureGcOptions {
  readonly dryRun?: boolean | undefined;
  readonly now?: Date | undefined;
  readonly gracePeriodHours?: number | undefined;
  readonly terminalRetentionDays?: number | undefined;
}

export interface CaptureGcResult {
  readonly dryRun: boolean;
  readonly expiredEvidenceReleased: number;
  readonly expiredCapturesPurged: number;
  readonly expiredUploads: number;
  readonly deletedAssets: number;
  readonly reclaimedBytes: number;
  readonly storageErrors: number;
}

interface AssetGcCandidate {
  readonly id: string;
  readonly sha256: string;
  readonly storage_key: string;
  readonly bytes: number;
}

/**
 * Safe advisory-locked garbage collector for expired capture evidence, aged terminal captures,
 * and unreachable binary assets past their grace period and cover lease.
 *
 * Each asset deletion acquires `pg_advisory_xact_lock(hashtext('forkcast_asset_' || sha256))`,
 * rechecks all live references inside the lock, deletes the row, and unlinks the blob before
 * releasing the lock — preventing concurrent uploads of the same SHA-256 from losing bytes.
 */
export const runCaptureGc = async (
  db: Database,
  storage: StoragePort,
  options: CaptureGcOptions = {},
): Promise<CaptureGcResult> => {
  const dryRun = options.dryRun === true;
  const now = options.now ?? new Date();
  const graceHours = options.gracePeriodHours ?? DEFAULT_GRACE_PERIOD_HOURS;
  const retentionDays = options.terminalRetentionDays ?? DEFAULT_TERMINAL_RETENTION_DAYS;
  const graceCutoff = new Date(now.getTime() - graceHours * 60 * 60 * 1000);
  const captureCutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);

  const expiredEvidence = {
    assetId: { not: null },
    expiresAt: { lte: now },
  };
  const expiredCaptures = {
    OR: [
      { expiresAt: { lte: now } },
      { status: { in: [...TERMINAL_CAPTURE_STATUSES] }, updatedAt: { lt: captureCutoff } },
    ],
  };

  const [expiredEvidenceReleased, expiredCapturesPurged] = dryRun
    ? await Promise.all([
        db.prisma.captureEvidence.count({ where: expiredEvidence }),
        db.prisma.capture.count({ where: expiredCaptures }),
      ])
    : await db.prisma.$transaction(async (tx) => {
        const released = await tx.captureEvidence.updateMany({
          where: expiredEvidence,
          data: { assetId: null },
        });
        const purged = await tx.capture.deleteMany({ where: expiredCaptures });
        return [released.count, purged.count] as const;
      });

  // Simulate phase one for a preview. A live run must respect any new references since the purge.
  const survivesPurge = dryRun
    ? Prisma.sql`AND (c."expires_at" IS NULL OR c."expires_at" > ${now})
        AND NOT (c."status" IN (${Prisma.join(TERMINAL_CAPTURE_STATUSES)})
          AND c."updated_at" < ${captureCutoff})`
    : Prisma.empty;

  // A variant may be shared by multiple originals. Every original must also be unreachable.
  const unreachable = Prisma.sql`
    a."created_at" < ${graceCutoff}
    AND NOT EXISTS (
      SELECT 1 FROM (
        SELECT a."id", a."cover_lease_until"
        UNION ALL
        SELECT parent."id", parent."cover_lease_until"
        FROM "asset_variant" av
        JOIN "asset" parent ON parent."id" = av."parent_id"
        WHERE av."child_id" = a."id"
      ) AS source
      WHERE source."cover_lease_until" > ${now}
        OR EXISTS (SELECT 1 FROM "recipe" r WHERE r."image_asset_id" = source."id")
        OR EXISTS (SELECT 1 FROM "recipe_provenance" p WHERE p."asset_id" = source."id")
        OR EXISTS (
          SELECT 1 FROM "capture_evidence" ce
          JOIN "capture" c ON c."id" = ce."capture_id"
          WHERE ce."asset_id" = source."id"
            AND (ce."expires_at" IS NULL OR ce."expires_at" > ${now})
            AND c."status" <> ${CAPTURE_STATUSES.DISCARDED}
            ${survivesPurge}
        )
    )
  `;
  const candidates = await db.prisma.$queryRaw<AssetGcCandidate[]>`
    SELECT a."id", a."sha256", a."storage_key", a."bytes"
    FROM "asset" a
    WHERE ${unreachable}
    ORDER BY a."sha256"
  `;
  let deletedAssets = 0;
  const staged = await storage.sweepStaged(new Date(now.getTime() - 60 * 60 * 1000), dryRun);
  let { reclaimedBytes, storageErrors } = staged;
  const unlinkFailed = new Error("Asset removal failed");

  for (const candidate of candidates) {
    if (!dryRun) {
      try {
        const removed = await db.prisma.$transaction(async (tx) => {
          const lockKey = `forkcast_asset_${candidate.sha256}`;
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
          // Wait for pending FK writes before taking the snapshot used by DELETE.
          await tx.$queryRaw`
            SELECT "id" FROM "asset"
            WHERE "id" = ${candidate.id}::uuid OR "id" IN (
              SELECT "parent_id" FROM "asset_variant" WHERE "child_id" = ${candidate.id}::uuid
            )
            ORDER BY "id" FOR UPDATE
          `;
          const deleted = await tx.$executeRaw`
            DELETE FROM "asset" a WHERE a."id" = ${candidate.id}::uuid AND ${unreachable}
          `;
          if (deleted === 0) return false;
          try {
            await storage.remove(candidate.storage_key);
          } catch {
            // Roll back the asset deletion so the next run can retry the unlink.
            throw unlinkFailed;
          }
          return true;
        });
        if (!removed) continue;
      } catch (error) {
        if (error !== unlinkFailed) throw error;
        storageErrors += 1;
        continue;
      }
    }
    deletedAssets += 1;
    reclaimedBytes += candidate.bytes;
  }

  return {
    dryRun,
    expiredEvidenceReleased,
    expiredCapturesPurged,
    expiredUploads: staged.expiredUploads,
    deletedAssets,
    reclaimedBytes,
    storageErrors,
  };
};
