import { errorEnvelopeSchema } from "@forkcast/core/contracts";
import { describe, expect, it } from "vitest";
import { LAST_SEEN_THROTTLE_MS } from "../../lib/auth/authenticate-device";
import { generateDeviceToken } from "../../lib/auth/secrets";
import { buildIntegrationApp, integrationDb } from "../integration-support/database";
import { bearer, pairDevice } from "../integration-support/pairing";

const lastSeenOf = async (id: string) =>
  (await integrationDb.prisma.device.findUniqueOrThrow({ where: { id } })).lastSeenAt;

describe("auth guard with device tokens", () => {
  it("accepts a valid token", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const response = await app.inject({
      method: "GET",
      url: "/v1/devices",
      headers: bearer(phone.token),
    });
    expect(response.statusCode).toBe(200);
  });

  it("rejects a revoked token with 401", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    await integrationDb.prisma.device.update({
      where: { id: phone.deviceId },
      data: { revokedAt: new Date() },
    });

    const response = await app.inject({
      method: "GET",
      url: "/v1/devices",
      headers: bearer(phone.token),
    });

    expect(response.statusCode).toBe(401);
    expect(errorEnvelopeSchema.parse(response.json()).code).toBe("UNAUTHENTICATED");
  });

  it("rejects a well-formed but unknown token with 401", async () => {
    const app = await buildIntegrationApp();
    const response = await app.inject({
      method: "GET",
      url: "/v1/devices",
      headers: bearer(generateDeviceToken()),
    });
    expect(response.statusCode).toBe(401);
  });

  it("updates last_seen_at at most once per throttle window", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const stale = new Date(Date.now() - LAST_SEEN_THROTTLE_MS - 1000);
    await integrationDb.prisma.device.update({
      where: { id: phone.deviceId },
      data: { lastSeenAt: stale },
    });
    const call = () =>
      app.inject({ method: "GET", url: "/v1/devices", headers: bearer(phone.token) });

    await call();
    const refreshed = await lastSeenOf(phone.deviceId);
    expect(refreshed?.getTime()).toBeGreaterThan(stale.getTime());

    await call();
    expect(await lastSeenOf(phone.deviceId)).toEqual(refreshed);
  });
});
