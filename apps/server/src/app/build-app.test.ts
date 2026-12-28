import { errorEnvelopeSchema, metaSchema } from "@forkcast/core/contracts";
import { describe, expect, it } from "vitest";
import { buildApp } from "./build-app";
import { createNoopCaptureQueue, fakeDb, testConfig } from "./test-support";

const build = (db = fakeDb()) =>
  buildApp({ config: testConfig(), captureQueue: createNoopCaptureQueue(), db });

describe("buildApp", () => {
  it("answers GET /health/live", async () => {
    const app = await build();
    const response = await app.inject({ method: "GET", url: "/health/live" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok" });
    expect(response.headers["x-request-id"]).toMatch(/^req_/);
  });

  it("answers GET /health/ready when the database responds", async () => {
    const app = await build();
    const response = await app.inject({ method: "GET", url: "/health/ready" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok", checks: { database: "ok" } });
  });

  it("answers 503 with the error envelope when the database is down", async () => {
    const app = await build(
      fakeDb({
        ping: async () => {
          throw new Error("connection refused");
        },
      }),
    );
    const response = await app.inject({ method: "GET", url: "/health/ready" });
    expect(response.statusCode).toBe(503);
    const body = errorEnvelopeSchema.parse(response.json());
    expect(body.code).toBe("NOT_READY");
    expect(JSON.stringify(body)).not.toContain("connection refused");
  });

  it("announces API 2 capture capabilities in GET /v1/meta", async () => {
    const app = await build();
    const response = await app.inject({ method: "GET", url: "/v1/meta" });
    expect(response.statusCode).toBe(200);
    const meta = metaSchema.parse(response.json());
    expect(response.headers["cache-control"]).toBe("private, no-store");
    expect(meta.apiVersion).toBe(2);
    expect(meta.capabilities).toEqual({
      recipeAi: true,
      voice: true,
      video: true,
      maxImages: null,
    });
    expect(meta.instanceId).toBe("018f0000-0000-7000-8000-000000000000");
  });

  it("answers an unknown route with a 404 envelope", async () => {
    const app = await build();
    const response = await app.inject({ method: "GET", url: "/nope" });
    expect(response.statusCode).toBe(404);
    expect(errorEnvelopeSchema.parse(response.json()).code).toBe("NOT_FOUND");
  });

  it("fails boot when a route declares no auth", async () => {
    const app = await build();
    expect(() => app.get("/v1/unguarded", async () => ({}))).toThrow("declares no auth");
  });

  it("rejects a non-public route with 401 by default", async () => {
    const app = await build();
    app.route({
      method: "GET",
      url: "/v1/private",
      config: { auth: "any" },
      handler: async () => ({}),
    });
    const response = await app.inject({ method: "GET", url: "/v1/private" });
    expect(response.statusCode).toBe(401);
    expect(errorEnvelopeSchema.parse(response.json()).code).toBe("UNAUTHENTICATED");
  });

  it("rejects every `any` route without a well-formed device token, before the database", async () => {
    const app = await build();
    await app.ready();
    const anyRoutes = app.routeTable.filter((route) => route.auth === "any");
    expect(anyRoutes.length).toBeGreaterThan(0);
    const headerCases = [
      {},
      { authorization: "Basic dXNlcjpwYXNz" },
      { authorization: "Bearer not-a-device-token" },
      { authorization: `Bearer fcd_${"a".repeat(10)}` },
    ];
    for (const route of anyRoutes) {
      for (const headers of headerCases) {
        const response = await app.inject({ method: route.method, url: route.path, headers });
        expect(response.statusCode, `${route.method} ${route.path}`).toBe(401);
        expect(errorEnvelopeSchema.parse(response.json()).code).toBe("UNAUTHENTICATED");
      }
    }
  });

  it("rejects `session` routes with 401 while no session strategy exists", async () => {
    const app = await build();
    app.route({
      method: "GET",
      url: "/v1/owner-only",
      config: { auth: "session" },
      handler: async () => ({}),
    });
    const response = await app.inject({ method: "GET", url: "/v1/owner-only" });
    expect(response.statusCode).toBe(401);
  });
});
