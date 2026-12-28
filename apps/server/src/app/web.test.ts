import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { errorEnvelopeSchema, metaSchema } from "@forkcast/core/contracts";
import { describe, expect, it } from "vitest";
import { buildApp } from "./build-app";
import { createNoopCaptureQueue, fakeDb, testConfig } from "./test-support";

describe("bundled web client", () => {
  it("serves navigation and versioned assets while keeping the API separate", async ({
    onTestFinished,
  }) => {
    const webDir = await mkdtemp(join(tmpdir(), "forkcast-web-"));
    onTestFinished(() => rm(webDir, { recursive: true, force: true }));
    const script = "_expo/static/app-0123456789abcdef0123456789abcdef.js";
    await mkdir(join(webDir, "_expo/static"), { recursive: true });
    await writeFile(join(webDir, script), "app()");
    await writeFile(join(webDir, "index.html"), "<main>Forkcast</main>");
    await writeFile(join(webDir, "private.js"), "not an asset");
    await writeFile(join(webDir, "_expo/static/build.json"), "{}");
    const app = await buildApp({
      webDir,
      config: testConfig({ FORKCAST_AI_PROVIDER: "groq", FORKCAST_ASR_PROVIDER: "groq" }),
      captureQueue: createNoopCaptureQueue(),
      db: fakeDb(),
    });
    onTestFinished(async () => {
      await app.close();
    });
    const headers = { accept: "text/html" };
    const page = await app.inject({ url: "/recipe/new", headers });
    expect(page.body).toBe("<main>Forkcast</main>");
    expect(page.headers["cache-control"]).toBe("no-cache");
    expect(page.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    const bundle = await app.inject({ url: `/${script}` });
    expect(bundle.body).toBe("app()");
    expect(bundle.headers["cache-control"]).toContain("immutable");
    for (const url of [
      "/private.js",
      "/_expo/static/build.json",
      "/assets/missing",
      "/health/missing",
      "/v1/missing",
      "/v2/missing",
    ]) {
      const res = await app.inject({ url, headers });
      expect(res.statusCode, url).toBe(404);
      expect(errorEnvelopeSchema.parse(res.json()).code).toBe("NOT_FOUND");
    }
    const recipes = await app.inject({ url: "/v1/recipes", headers });
    expect(recipes.statusCode).toBe(401);
    const meta = await app.inject({ url: "/v1/meta", headers });
    expect(metaSchema.parse(meta.json()).capabilities).toEqual({
      recipeAi: true,
      voice: true,
      video: false,
      maxImages: 3,
    });
  });
});
