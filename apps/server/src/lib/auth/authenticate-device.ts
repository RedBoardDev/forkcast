import type { Database } from "../../infra/db/port";
import type { Principal } from "../request-context";
import { findActiveDeviceByTokenHash, touchDeviceLastSeen } from "./db-access";
import { hashSecret, isDeviceTokenFormat } from "./secrets";

export const LAST_SEEN_THROTTLE_MS = 5 * 60 * 1000;

const BEARER_PREFIX = "Bearer ";

/** Returns the device principal for a valid `Authorization: Bearer fcd_…`, else null. */
export const authenticateDevice = async (
  db: Database,
  authorization: string | undefined,
  now: Date,
): Promise<Principal | null> => {
  if (authorization === undefined || !authorization.startsWith(BEARER_PREFIX)) return null;
  const token = authorization.slice(BEARER_PREFIX.length);
  if (!isDeviceTokenFormat(token)) return null;

  const device = await findActiveDeviceByTokenHash(db, hashSecret(token));
  if (device === null) return null;

  const lastSeen = device.lastSeenAt?.getTime() ?? 0;
  if (now.getTime() - lastSeen >= LAST_SEEN_THROTTLE_MS) {
    await touchDeviceLastSeen(db, device.id, now);
  }
  return { kind: "device", id: device.id };
};
