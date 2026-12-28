import type { Database } from "../../../../infra/db/port";

export const pingDatabase = (db: Database): Promise<void> => db.ping();
