import { createHash, randomBytes } from "node:crypto";

const DEVICE_TOKEN_PREFIX = "fcd_";
const DEVICE_TOKEN_PATTERN = /^fcd_[A-Za-z0-9_-]{43}$/;

/** `fcd_` + 256 random bits in base64url. Shown once; only its hash is stored. */
export const generateDeviceToken = (): string =>
  `${DEVICE_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;

export const isDeviceTokenFormat = (value: string): boolean => DEVICE_TOKEN_PATTERN.test(value);

/**
 * Plain SHA-256, no key: tokens and pairing codes are random, and rows are looked up by
 * hash, so no secret is ever compared in application code.
 */
export const hashSecret = (secret: string): string =>
  createHash("sha256").update(secret).digest("hex");
