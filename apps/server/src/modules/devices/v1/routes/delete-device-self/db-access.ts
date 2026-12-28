import type { Database } from "../../../../../infra/db/port";

/** Returns false when the device does not exist or is already revoked. */
export const revokeDevice = async (db: Database, id: string, now: Date): Promise<boolean> => {
  const { count } = await db.prisma.device.updateMany({
    where: { id, revokedAt: null },
    data: { revokedAt: now },
  });
  return count > 0;
};
