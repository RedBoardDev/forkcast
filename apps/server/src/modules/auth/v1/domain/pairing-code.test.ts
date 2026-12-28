import { describe, expect, it } from "vitest";
import { buildPairingUrl, generatePairingCode, normalizePairingCode } from "./pairing-code";

describe("generatePairingCode", () => {
  it("returns 8 base32 characters", () => {
    for (let run = 0; run < 200; run += 1) {
      expect(generatePairingCode()).toMatch(/^[A-Z2-7]{8}$/);
    }
  });

  it("does not repeat", () => {
    const codes = new Set(Array.from({ length: 200 }, generatePairingCode));
    expect(codes.size).toBe(200);
  });
});

describe("normalizePairingCode", () => {
  it("ignores case, spaces and dashes", () => {
    expect(normalizePairingCode(" abcd-2345 ")).toBe("ABCD2345");
    expect(normalizePairingCode("AB CD 23 45")).toBe("ABCD2345");
  });
});

describe("buildPairingUrl", () => {
  it("carries the server and the code as query parameters", () => {
    const url = new URL(buildPairingUrl("https://cook.example.com", "ABCD2345"));
    expect(url.protocol).toBe("forkcast:");
    expect(url.host).toBe("pair");
    expect(url.searchParams.get("server")).toBe("https://cook.example.com");
    expect(url.searchParams.get("code")).toBe("ABCD2345");
  });
});
