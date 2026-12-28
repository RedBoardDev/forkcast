import { deviceSchema, pageSchema } from "@forkcast/core/contracts";
import { describe, expect, it } from "vitest";
import { buildIntegrationApp } from "../../../../../app/integration-support/database";
import { bearer, pairDevice } from "../../../../../app/integration-support/pairing";

const devicePage = pageSchema(deviceSchema);

describe("GET /v1/devices", () => {
  it("lists active devices newest first and flags the caller", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app, "Phone");
    const tablet = await pairDevice(app, "Tablet");

    const response = await app.inject({
      method: "GET",
      url: "/v1/devices",
      headers: bearer(phone.token),
    });

    expect(response.statusCode).toBe(200);
    const page = devicePage.parse(response.json());
    expect(page.items.map((device) => [device.id, device.isCurrent])).toEqual([
      [tablet.deviceId, false],
      [phone.deviceId, true],
    ]);
    expect(page.nextCursor).toBeNull();
  });

  it("pages with a cursor and returns every device once", async () => {
    const app = await buildIntegrationApp();
    const paired = [];
    for (const name of ["A", "B", "C"]) paired.push(await pairDevice(app, name));
    const caller = bearer(paired[0]?.token ?? "");

    const first = devicePage.parse(
      (await app.inject({ method: "GET", url: "/v1/devices?limit=2", headers: caller })).json(),
    );
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();

    const second = devicePage.parse(
      (
        await app.inject({
          method: "GET",
          url: `/v1/devices?limit=2&cursor=${first.nextCursor}`,
          headers: caller,
        })
      ).json(),
    );
    expect(second.nextCursor).toBeNull();
    const ids = [...first.items, ...second.items].map((device) => device.id);
    expect(ids.sort()).toEqual(paired.map((device) => device.deviceId).sort());
  });

  it("rejects an invalid cursor with 400", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const response = await app.inject({
      method: "GET",
      url: "/v1/devices?cursor=garbage",
      headers: bearer(phone.token),
    });
    expect(response.statusCode).toBe(400);
  });
});
