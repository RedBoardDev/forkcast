import type { Database } from "../../infra/db/port";

export const findActiveDeviceByTokenHash = (db: Database, tokenHash: string) =>
  db.prisma.device.findFirst({
    where: { tokenHash, revokedAt: null },
    select: { id: true, lastSeenAt: true },
  });

export const touchDeviceLastSeen = async (db: Database, id: string, now: Date): Promise<void> => {
  await db.prisma.device.update({ where: { id }, data: { lastSeenAt: now } });
};
