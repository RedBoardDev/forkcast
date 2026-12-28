import type { Database } from "../../../../../infra/db/port";
import { hashSecret } from "../../../../../lib/auth/secrets";
import { generatePairingCode, PAIRING_CODE_TTL_MS } from "../../domain/pairing-code";
import { insertPairingCode } from "./db-access";

export interface PairingCode {
  readonly code: string;
  readonly expiresAt: Date;
}

/** Backs `forkcast pair`. The plain code is returned once and never stored. */
export const createPairingCode = async (
  db: Database,
  now: Date = new Date(),
): Promise<PairingCode> => {
  const code = generatePairingCode();
  const expiresAt = new Date(now.getTime() + PAIRING_CODE_TTL_MS);
  await insertPairingCode(db, { codeHash: hashSecret(code), expiresAt }, now);
  return { code, expiresAt };
};
