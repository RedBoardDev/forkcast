import type { Platform } from "@forkcast/core/contracts";
import type { Database } from "../../../../../infra/db/port";

interface Claim {
  readonly codeHash: string;
  readonly deviceName: string;
  readonly platform: Platform;
  readonly tokenHash: string;
}

/**
 * Consumes the code and creates the device in one transaction. The conditional update makes
 * the code single-use even under concurrent claims. Returns null when the code is unknown,
 * expired or already used.
 */
export const claimPairingCode = (db: Database, claim: Claim, now: Date) =>
  db.prisma.$transaction(async (tx) => {
    const consumed = await tx.pairingCode.updateMany({
      where: { codeHash: claim.codeHash, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (consumed.count === 0) return null;
    return tx.device.create({
      data: {
        name: claim.deviceName,
        platform: claim.platform,
        tokenHash: claim.tokenHash,
        lastSeenAt: now,
      },
      select: { id: true },
    });
  });
