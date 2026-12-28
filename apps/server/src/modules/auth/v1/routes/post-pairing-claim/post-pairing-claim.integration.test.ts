import { errorEnvelopeSchema, pairingClaimResultSchema } from "@forkcast/core/contracts";
import { describe, expect, it } from "vitest";
import {
  buildIntegrationApp,
  integrationDb,
} from "../../../../../app/integration-support/database";
import { hashSecret } from "../../../../../lib/auth/secrets";
import { createPairingCode } from "../../commands/create-pairing-code/command";
import { PAIRING_CODE_TTL_MS } from "../../domain/pairing-code";

const claim = (code: string) => ({
  method: "POST" as const,
  url: "/v1/pairing/claim",
  payload: { code, deviceName: "Kitchen iPhone", platform: "ios" },
});

const expectInvalidCode = (response: { statusCode: number; json: () => unknown }) => {
  expect(response.statusCode).toBe(400);
  expect(errorEnvelopeSchema.parse(response.json()).code).toBe("PAIRING_CODE_INVALID");
};

describe("POST /v1/pairing/claim", () => {
  it("creates a device and returns its token once, storing only the hashes", async () => {
    const app = await buildIntegrationApp();
    const { code } = await createPairingCode(integrationDb);

    const response = await app.inject(claim(code));

    expect(response.statusCode).toBe(201);
    const body = pairingClaimResultSchema.parse(response.json());
    expect(body.token).toMatch(/^fcd_/);
    const device = await integrationDb.prisma.device.findUniqueOrThrow({
      where: { id: body.deviceId },
    });
    expect(device).toMatchObject({
      name: "Kitchen iPhone",
      platform: "ios",
      tokenHash: hashSecret(body.token),
      revokedAt: null,
    });
    const codes = await integrationDb.prisma.pairingCode.findMany();
    expect(codes.map((row) => row.codeHash)).toEqual([hashSecret(code)]);
  });

  it("accepts the code as typed: lower case, with a dash", async () => {
    const app = await buildIntegrationApp();
    const { code } = await createPairingCode(integrationDb);
    const typed = `${code.slice(0, 4)}-${code.slice(4)}`.toLowerCase();

    expect((await app.inject(claim(typed))).statusCode).toBe(201);
  });

  it("rejects a reused code", async () => {
    const app = await buildIntegrationApp();
    const { code } = await createPairingCode(integrationDb);

    expect((await app.inject(claim(code))).statusCode).toBe(201);
    expectInvalidCode(await app.inject(claim(code)));
    expect(await integrationDb.prisma.device.count()).toBe(1);
  });

  it("rejects an expired code", async () => {
    const app = await buildIntegrationApp();
    const { code } = await createPairingCode(
      integrationDb,
      new Date(Date.now() - PAIRING_CODE_TTL_MS - 1000),
    );

    expectInvalidCode(await app.inject(claim(code)));
    expect(await integrationDb.prisma.device.count()).toBe(0);
  });

  it("rejects a wrong code", async () => {
    const app = await buildIntegrationApp();
    await createPairingCode(integrationDb);

    expectInvalidCode(await app.inject(claim("AAAAAAAA")));
    expect(await integrationDb.prisma.device.count()).toBe(0);
  });

  it("allows 5 claims per minute per IP", async () => {
    const app = await buildIntegrationApp();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expectInvalidCode(await app.inject(claim("AAAAAAAA")));
    }
    const limited = await app.inject(claim("AAAAAAAA"));
    expect(limited.statusCode).toBe(429);
    expect(errorEnvelopeSchema.parse(limited.json()).code).toBe("RATE_LIMITED");
  });
});
