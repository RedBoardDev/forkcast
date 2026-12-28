import { unitSchema } from "@forkcast/core/contracts";
import type { Database } from "../../../../../infra/db/port";

/** Every unit with its aliases, in a stable order. */
export const findUnits = async (db: Database) => {
  const rows = await db.prisma.unit.findMany({
    orderBy: { id: "asc" },
    include: { aliases: { orderBy: [{ lang: "asc" }, { text: "asc" }] } },
  });
  return rows.map((row) => unitSchema.parse(row));
};
