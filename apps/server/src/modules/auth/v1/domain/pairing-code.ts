import { randomBytes } from "node:crypto";

export const PAIRING_CODE_TTL_MS = 5 * 60 * 1000;

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const CODE_LENGTH = 8;

/** 8 base32 characters: 40 random bits, 5 bits per character. */
export const generatePairingCode = (): string => {
  const value = randomBytes(5).readUIntBE(0, 5);
  let code = "";
  for (let index = CODE_LENGTH - 1; index >= 0; index -= 1) {
    code += BASE32_ALPHABET.charAt(Math.floor(value / 32 ** index) % 32);
  }
  return code;
};

/** Accepts the code as typed: any case, with spaces or dashes. */
export const normalizePairingCode = (input: string): string =>
  input.replace(/[\s-]/g, "").toUpperCase();

export const buildPairingUrl = (publicUrl: string, code: string): string => {
  const url = new URL("forkcast://pair");
  url.searchParams.set("server", publicUrl);
  url.searchParams.set("code", code);
  return url.toString();
};
