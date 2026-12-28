import { buildApp } from "@forkcast/server/app/build-app";
import { PUBLIC_ROUTES } from "@forkcast/server/app/public-routes";
import { createNoopCaptureQueue, fakeDb, testConfig } from "@forkcast/server/app/test-support";
import { describe, expect, it } from "vitest";
import { findAuthViolations } from "./auth-walk";

describe("auth walk", () => {
  it("passes over every registered route", async () => {
    const app = await buildApp({
      config: testConfig(),
      captureQueue: createNoopCaptureQueue(),
      db: fakeDb(),
    });
    await app.ready();
    const keys = app.routeTable.map((route) => `${route.method} ${route.path}`);
    expect(keys).toEqual(
      expect.arrayContaining([
        "GET /v1/meta",
        "GET /health/live",
        "GET /health/ready",
        "PUT /v1/captures/:id",
        "POST /v1/captures/:id/commit",
        "GET /v1/assets/:id",
      ]),
    );
    expect(findAuthViolations(app.routeTable, PUBLIC_ROUTES)).toEqual([]);
  });

  it("fails on a seeded route without auth", () => {
    const routes = [{ method: "GET", path: "/v1/secret", auth: undefined }];
    expect(findAuthViolations(routes, PUBLIC_ROUTES)).toEqual([
      "GET /v1/secret: missing or invalid auth",
    ]);
  });

  it("fails on a seeded public route outside the allow-list", () => {
    const routes = [{ method: "GET", path: "/v1/leak", auth: "public" }];
    expect(findAuthViolations(routes, PUBLIC_ROUTES)).toEqual([
      "GET /v1/leak: public but not in the allow-list",
    ]);
  });

  it("fails when the app registers a route outside the allow-list as public", async () => {
    const boot = buildApp({
      config: testConfig(),
      db: fakeDb(),
      publicRoutes: new Set(["GET /v1/meta"]),
    });
    await expect(boot).rejects.toThrow("not in the allow-list");
  });
});
