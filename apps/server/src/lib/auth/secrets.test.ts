import { describe, expect, it } from "vitest";
import { generateDeviceToken, hashSecret, isDeviceTokenFormat } from "./secrets";

describe("device tokens", () => {
  it("carries the fcd_ prefix and 256 random bits", () => {
    const token = generateDeviceToken();
    expect(token).toMatch(/^fcd_/);
    expect(Buffer.from(token.slice(4), "base64url")).toHaveLength(32);
    expect(isDeviceTokenFormat(token)).toBe(true);
    expect(generateDeviceToken()).not.toBe(token);
  });

  it("rejects malformed tokens", () => {
    expect(isDeviceTokenFormat("")).toBe(false);
    expect(isDeviceTokenFormat("fcd_short")).toBe(false);
    expect(isDeviceTokenFormat(`xyz_${"a".repeat(43)}`)).toBe(false);
    expect(isDeviceTokenFormat(`fcd_${"a".repeat(42)}!`)).toBe(false);
  });
});

describe("hashSecret", () => {
  it("is a stable SHA-256 hex digest that never contains the secret", () => {
    const token = generateDeviceToken();
    expect(hashSecret(token)).toBe(hashSecret(token));
    expect(hashSecret(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashSecret(token)).not.toContain(token.slice(4));
    expect(hashSecret("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});
