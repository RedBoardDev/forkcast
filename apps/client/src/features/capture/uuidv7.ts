const fillRandomBytes = (out: Uint8Array<ArrayBuffer>): void => {
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.getRandomValues === "function"
  ) {
    globalThis.crypto.getRandomValues(out);
    return;
  }
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Math.floor(Math.random() * 256);
  }
};

const toHex = (byte: number): string => byte.toString(16).padStart(2, "0");

/**
 * Pure TypeScript RFC 9562 UUIDv7 generator (48-bit Unix ms timestamp + version 7 + variant 10 + 74 random bits).
 */
export const generateUuidV7 = (
  nowMs: number = Date.now(),
  randomFill: (out: Uint8Array<ArrayBuffer>) => void = fillRandomBytes,
): string => {
  const bytes = new Uint8Array(16);
  randomFill(bytes);

  const ts = Math.max(0, Math.floor(nowMs));
  bytes[0] = Math.floor(ts / 2 ** 40) & 0xff;
  bytes[1] = Math.floor(ts / 2 ** 32) & 0xff;
  bytes[2] = (ts >>> 24) & 0xff;
  bytes[3] = (ts >>> 16) & 0xff;
  bytes[4] = (ts >>> 8) & 0xff;
  bytes[5] = ts & 0xff;

  // Version 7 (0111xxxx)
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  // RFC 9562 variant (10xxxxxx)
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;

  let hex = "";
  for (let i = 0; i < 16; i += 1) {
    hex += toHex(bytes[i] ?? 0);
  }

  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
};
