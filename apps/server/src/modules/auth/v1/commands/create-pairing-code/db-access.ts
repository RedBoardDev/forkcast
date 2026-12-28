import type { Database } from "../../../../../infra/db/port";

interface NewPairingCode {
  readonly codeHash: string;
  readonly expiresAt: Date;
}

/** Inserts the code and drops expired ones, so the table stays small. */
export const insertPairingCode = async (
  db: Database,
  code: NewPairingCode,
  now: Date,
): Promise<void> => {
  await db.prisma.$transaction([
    db.prisma.pairingCode.deleteMany({ where: { expiresAt: { lt: now } } }),
    db.prisma.pairingCode.create({ data: code }),
  ]);
};
