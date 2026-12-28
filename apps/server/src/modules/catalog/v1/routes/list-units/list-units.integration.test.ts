import { listUnits } from "@forkcast/core/contracts";
import { describe, expect, it } from "vitest";
import { buildIntegrationApp } from "../../../../../app/integration-support/database";
import { bearer, pairDevice } from "../../../../../app/integration-support/pairing";

describe("GET /v1/units", () => {
  it("lists every seeded unit with its aliases", async () => {
    const app = await buildIntegrationApp();
    const phone = await pairDevice(app);
    const response = await app.inject({
      method: "GET",
      url: "/v1/units",
      headers: bearer(phone.token),
    });

    expect(response.statusCode).toBe(200);
    const page = listUnits.response.parse(response.json());
    expect(page.nextCursor).toBeNull();
    const ids = page.items.map((unit) => unit.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "g",
        "kg",
        "ml",
        "dl",
        "tbsp",
        "tbsp_metric",
        "tsp_metric",
        "rkl",
        "pinch",
      ]),
    );
    expect(page.items.find((unit) => unit.id === "rkl")).toMatchObject({
      dimension: "volume",
      toBase: 15,
      system: "fi",
    });
    const tbsp = page.items.find((unit) => unit.id === "tbsp");
    expect(tbsp).toMatchObject({ dimension: "volume", toBase: 14.7868, system: "us" });
    expect(tbsp?.aliases).toEqual(
      expect.arrayContaining([{ lang: "en", text: "tbsp", isDisplay: true, isAbbrev: true }]),
    );
    const tbspMetric = page.items.find((unit) => unit.id === "tbsp_metric");
    expect(tbspMetric).toMatchObject({ dimension: "volume", toBase: 15, system: "metric" });
    expect(tbspMetric?.aliases).toEqual(
      expect.arrayContaining([
        { lang: "fr", text: "càs", isDisplay: true, isAbbrev: true },
        { lang: "fr", text: "c. à s.", isDisplay: false, isAbbrev: true },
        { lang: "fr", text: "cs", isDisplay: false, isAbbrev: true },
        { lang: "fr", text: "cuillère à soupe", isDisplay: false, isAbbrev: false },
      ]),
    );
    const tspMetric = page.items.find((unit) => unit.id === "tsp_metric");
    expect(tspMetric).toMatchObject({ dimension: "volume", toBase: 5, system: "metric" });
    expect(tspMetric?.aliases).toEqual(
      expect.arrayContaining([
        { lang: "fr", text: "càc", isDisplay: true, isAbbrev: true },
        { lang: "fr", text: "c. à c.", isDisplay: false, isAbbrev: true },
        { lang: "fr", text: "cc", isDisplay: false, isAbbrev: true },
        { lang: "fr", text: "cuillère à café", isDisplay: false, isAbbrev: false },
      ]),
    );
  });
});
