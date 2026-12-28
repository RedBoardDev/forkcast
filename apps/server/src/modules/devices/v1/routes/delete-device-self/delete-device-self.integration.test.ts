import { describe, expect, it } from "vitest";
import {
  buildIntegrationApp,
  integrationDb,
} from "../../../../../app/integration-support/database";
import { bearer, pairDevice } from "../../../../../app/integration-support/pairing";

describe("DELETE /v1/devices/self", () => {
  it("revokes the calling device only, and its token stops working", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app, "Phone");
    const tablet = await pairDevice(app, "Tablet");

    const response = await app.inject({
      method: "DELETE",
      url: "/v1/devices/self",
      headers: bearer(phone.token),
    });

    expect(response.statusCode).toBe(204);
    expect(response.body).toBe("");
    const revoked = await integrationDb.prisma.device.findUniqueOrThrow({
      where: { id: phone.deviceId },
    });
    expect(revoked.revokedAt).not.toBeNull();
    const again = await app.inject({
      method: "GET",
      url: "/v1/devices",
      headers: bearer(phone.token),
    });
    expect(again.statusCode).toBe(401);
    const other = await app.inject({
      method: "GET",
      url: "/v1/devices",
      headers: bearer(tablet.token),
    });
    expect(other.statusCode).toBe(200);
  });
});
