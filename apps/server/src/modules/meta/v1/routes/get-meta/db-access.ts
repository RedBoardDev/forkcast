import type { Database } from "../../../../../infra/db/port";

export const findInstanceId = async (db: Database): Promise<string | null> =>
  (await db.findInstance())?.id ?? null;
