import { getHealthLive, liveSchema } from "@forkcast/core/contracts";

describe("@forkcast/core/contracts", () => {
  it("resolves from the client and validates a response", () => {
    expect(getHealthLive.path).toBe("/health/live");
    expect(liveSchema.parse({ status: "ok" })).toEqual({ status: "ok" });
  });
});
