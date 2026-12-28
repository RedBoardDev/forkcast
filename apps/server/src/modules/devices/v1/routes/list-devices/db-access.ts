import type { Database } from "../../../../../infra/db/port";

interface DevicePage {
  /** Id of the last device of the previous page. */
  readonly afterId: string | undefined;
  readonly take: number;
}

/** Active devices, newest first (ids are UUIDv7). */
export const findActiveDevices = (db: Database, page: DevicePage) =>
  db.prisma.device.findMany({
    where: { revokedAt: null, ...(page.afterId === undefined ? {} : { id: { lt: page.afterId } }) },
    orderBy: { id: "desc" },
    take: page.take,
    select: { id: true, name: true, platform: true, createdAt: true, lastSeenAt: true },
  });
