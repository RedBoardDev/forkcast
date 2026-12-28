import { errorEnvelopeSchema } from "@forkcast/core/contracts";
import { describe, expect, it } from "vitest";
import { buildIntegrationApp } from "../../../../../app/integration-support/database";
import { bearer, pairDevice } from "../../../../../app/integration-support/pairing";

describe("GET /v1/recipes/{id}", () => {
  it("answers 404 NOT_FOUND for an unknown id", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const response = await app.inject({
      method: "GET",
      url: "/v1/recipes/0193a000-0000-7000-8000-000000000000",
      headers: bearer(phone.token),
    });
    expect(response.statusCode).toBe(404);
    expect(errorEnvelopeSchema.parse(response.json()).code).toBe("NOT_FOUND");
  });

  it("answers 400 for an id that is not a UUID", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const response = await app.inject({
      method: "GET",
      url: "/v1/recipes/not-a-uuid",
      headers: bearer(phone.token),
    });
    expect(response.statusCode).toBe(400);
  });
});
