import { scanFridge, searchPantry } from "@forkcast/core/contracts";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../../../../../app/build-app";
import { createNoopCaptureQueue, fakeDb, testConfig } from "../../../../../app/test-support";
import type { FridgeVisionPort } from "../../../../../infra/adapters/ai/port";
import * as auth from "../../../../../lib/auth/authenticate-device";

const scan = {
  items: [{ name: "tomate", quantity: 3, unit: "piece", confidence: "clear" }],
} as const;
const apps: Awaited<ReturnType<typeof buildApp>>[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(apps.splice(0).map((app) => app.close()));
});
const fixture = async (authorized = true) => {
  if (authorized)
    vi.spyOn(auth, "authenticateDevice").mockResolvedValue({ kind: "device", id: "fixture" });
  const vision = {
    enabled: true,
    scan: vi.fn<FridgeVisionPort["scan"]>().mockResolvedValue({ items: [...scan.items] }),
  };
  const app = await buildApp({
    db: fakeDb(),
    config: testConfig(),
    captureQueue: createNoopCaptureQueue(),
    fridgeVision: vision,
  });
  apps.push(app);
  const image = await sharp({
    create: { width: 16, height: 12, channels: 3, background: "#397557" },
  })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
  const post = (data = image, count = 1) => {
    const part = Buffer.concat([
      Buffer.from(
        '--boundary\r\nContent-Disposition: form-data; name="file"; filename="fridge.jpg"\r\nContent-Type: image/jpeg\r\n\r\n',
      ),
      data,
      Buffer.from("\r\n"),
    ]);
    return app.inject({
      method: "POST",
      url: scanFridge.path,
      headers: { "content-type": "multipart/form-data; boundary=boundary" },
      payload: Buffer.concat([
        ...Array.from({ length: count }, () => part),
        Buffer.from("--boundary--\r\n"),
      ]),
    });
  };
  return { app, vision, post };
};

describe("fridge photo route", () => {
  it("rejects a photo when vision is disabled", async () => {
    const { vision, post } = await fixture();
    vision.enabled = false;
    expect((await post()).statusCode).toBe(503);
    expect(vision.scan).not.toHaveBeenCalled();
  });
  it("requires a device for both the photo and the reviewed pantry", async () => {
    const { app, post, vision } = await fixture(false);
    expect((await post()).statusCode).toBe(401);
    expect(
      (await app.inject({ method: "POST", url: searchPantry.path, payload: {} })).statusCode,
    ).toBe(401);
    expect(vision.scan).not.toHaveBeenCalled();
  });
  it("normalizes the image and returns a single scan without saving a capture", async () => {
    const { post, vision } = await fixture();
    const response = await post();
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(scan);
    expect(response.headers["cache-control"]).toContain("no-store");
    expect(vision.scan).toHaveBeenCalledTimes(1);
    const photo = vision.scan.mock.calls[0]?.[0];
    if (!photo) throw new Error("Missing photo");
    const metadata = await sharp(photo.data).metadata();
    expect(metadata.width).toBe(12);
    expect(metadata.exif).toBeUndefined();
  });
  it("rejects invalid images and multiple files before calling vision", async () => {
    const { post, vision } = await fixture();
    expect((await post(Buffer.from("invalid"))).statusCode).toBe(422);
    expect((await post(undefined, 2)).statusCode).toBe(413);
    expect(vision.scan).not.toHaveBeenCalled();
  });
  it("hides provider errors and does not retry the scan", async () => {
    const { post, vision } = await fixture();
    vision.scan.mockRejectedValueOnce(new Error("provider detail"));
    const response = await post();
    expect(response.statusCode).toBe(503);
    expect(response.body).not.toContain("provider detail");
    expect(vision.scan).toHaveBeenCalledOnce();
  });
});
