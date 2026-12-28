import { type AssetVariant, CAPTURE_STATUSES } from "@forkcast/core/contracts";
import type { Database } from "../../../../../infra/db/port";

const UNATTACHED_COVER_GRACE_MS = 24 * 60 * 60 * 1000;

export interface AuthorizedAssetRow {
  readonly id: string;
  readonly sha256: string;
  readonly mimeType: string;
  readonly bytes: number;
  readonly storageKey: string;
}

/**
 * Returns an asset (or its requested variant child, falling back cleanly to the parent if the
 * variant does not exist) only if it exists, is not expired, and is authorized via:
 * - an active non-deleted recipe,
 * - an active non-expired, non-discarded capture evidence reference,
 * - an active renewable cover upload lease (`coverLeaseUntil > now`), or
 * - any authorized live parent (when fetching a variant asset directly).
 */
export const findAuthorizedAsset = async (
  db: Database,
  id: string,
  now: Date,
  variant?: AssetVariant | undefined,
): Promise<AuthorizedAssetRow | null> => {
  const asset = await db.prisma.asset.findUnique({
    where: { id },
    select: {
      id: true,
      sha256: true,
      mimeType: true,
      bytes: true,
      storageKey: true,
      thumbhash: true,
      createdAt: true,
      expiresAt: true,
      coverLeaseUntil: true,
      provenance: { where: { recipe: { deletedAt: null } }, take: 1, select: { id: true } },
      recipes: {
        where: { deletedAt: null },
        take: 1,
        select: { id: true },
      },
      captureEvidence: {
        where: {
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          capture: {
            status: { not: CAPTURE_STATUSES.DISCARDED },
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          },
        },
        take: 1,
        select: { id: true },
      },
      variantOf: {
        select: {
          parent: {
            select: {
              expiresAt: true,
              coverLeaseUntil: true,
              provenance: { where: { recipe: { deletedAt: null } }, take: 1, select: { id: true } },
              recipes: { where: { deletedAt: null }, take: 1, select: { id: true } },
              captureEvidence: {
                where: {
                  OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
                  capture: {
                    status: { not: CAPTURE_STATUSES.DISCARDED },
                    OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
                  },
                },
                take: 1,
                select: { id: true },
              },
            },
          },
        },
      },
    },
  });

  if (asset === null) return null;
  if (asset.expiresAt !== null && asset.expiresAt <= now) return null;

  const hasActiveCoverLease = asset.coverLeaseUntil !== null && asset.coverLeaseUntil > now;
  const hasAuthorizedParent = asset.variantOf.some((v) => {
    const parentNotExpired = v.parent.expiresAt === null || v.parent.expiresAt > now;
    if (!parentNotExpired) return false;
    const parentHasLease = v.parent.coverLeaseUntil !== null && v.parent.coverLeaseUntil > now;
    return (
      parentHasLease ||
      v.parent.provenance.length > 0 ||
      v.parent.recipes.length > 0 ||
      v.parent.captureEvidence.length > 0
    );
  });

  const isAuthorized =
    hasActiveCoverLease ||
    asset.provenance.length > 0 ||
    asset.recipes.length > 0 ||
    asset.captureEvidence.length > 0 ||
    hasAuthorizedParent;

  if (!isAuthorized) {
    // Legacy fallback for standalone covers created before `cover_lease_until` existed.
    const withinGrace = now.getTime() - asset.createdAt.getTime() < UNATTACHED_COVER_GRACE_MS;
    if (!withinGrace || asset.thumbhash === null) return null;

    const [anyEvidence, anyRecipe] = await Promise.all([
      db.prisma.captureEvidence.findFirst({ where: { assetId: asset.id }, select: { id: true } }),
      db.prisma.recipe.findFirst({ where: { imageAssetId: asset.id }, select: { id: true } }),
    ]);
    if (anyEvidence !== null || anyRecipe !== null) return null;
  }

  if (variant !== undefined) {
    const variantRow = await db.prisma.assetVariant.findFirst({
      where: { parentId: asset.id, variant },
      orderBy: { transformRev: "desc" },
      select: {
        child: {
          select: {
            id: true,
            sha256: true,
            mimeType: true,
            bytes: true,
            storageKey: true,
            expiresAt: true,
          },
        },
      },
    });
    const child = variantRow?.child;
    if (child !== undefined && (child.expiresAt === null || child.expiresAt > now)) {
      return {
        id: child.id,
        sha256: child.sha256,
        mimeType: child.mimeType,
        bytes: child.bytes,
        storageKey: child.storageKey,
      };
    }
  }

  return {
    id: asset.id,
    sha256: asset.sha256,
    mimeType: asset.mimeType,
    bytes: asset.bytes,
    storageKey: asset.storageKey,
  };
};
