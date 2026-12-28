import { describe, expect, it } from "vitest";
import {
  deleteDeviceSelf,
  ERROR_CODES,
  errorEnvelopeSchema,
  getHealthReady,
  getMeta,
  listQuerySchema,
  pairingClaimSchema,
  postPairingClaim,
} from "./index";

describe("contracts", () => {
  it("accepts a valid error envelope and rejects an unknown code", () => {
    const ok = { code: ERROR_CODES.VALIDATION, message: "bad", requestId: "req_1" };
    expect(errorEnvelopeSchema.safeParse(ok).success).toBe(true);
    expect(errorEnvelopeSchema.safeParse({ ...ok, code: "NOPE" }).success).toBe(false);
  });

  it("gives every route an explicit auth value and the common error responses", () => {
    for (const route of [getMeta, getHealthReady]) {
      expect(route.auth).toBe("public");
      expect(Object.keys(route.responses)).toContain("500");
    }
  });

  it("keys the success response by the declared status", () => {
    expect(Object.keys(getMeta.responses)).toContain("200");
    expect(Object.keys(postPairingClaim.responses)).toContain("201");
    expect(Object.keys(deleteDeviceSelf.responses)).toContain("204");
    expect(Object.keys(deleteDeviceSelf.responses)).not.toContain("200");
  });

  it("rejects an unknown platform and caps the list limit", () => {
    const claim = { code: "ABCD2345", deviceName: "iPhone", platform: "ios" };
    expect(pairingClaimSchema.safeParse(claim).success).toBe(true);
    expect(pairingClaimSchema.safeParse({ ...claim, platform: "symbian" }).success).toBe(false);
    expect(listQuerySchema.parse({}).limit).toBe(30);
    expect(listQuerySchema.safeParse({ limit: "101" }).success).toBe(false);
  });
});
