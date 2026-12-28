import type { PrismaClient } from "./generated/client";

interface InstanceRow {
  readonly id: string;
}

/** What the HTTP layer needs from the database. Tests inject a fake. */
export interface Database {
  /** For `db-access.ts` files. A unit-test fake points it at an unreachable database. */
  readonly prisma: PrismaClient;
  ping(): Promise<void>;
  findInstance(): Promise<InstanceRow | null>;
  close(): Promise<void>;
}
