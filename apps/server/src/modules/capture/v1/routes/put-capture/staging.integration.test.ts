import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import {
  buildIntegrationApp,
  integrationDb,
} from "../../../../../app/integration-support/database";
import { bearer, pairDevice } from "../../../../../app/integration-support/pairing";
import { createNoopCaptureQueue } from "../../../../../app/test-support";
import { createLocalStorage } from "../../../../../infra/adapters/storage/local-storage";

it("discards staged files on multipart, metadata, or enqueue failures", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "forkcast-intake-"));
  const app = await buildIntegrationApp({
    storage: createLocalStorage(root),
    captureQueue: {
      ...createNoopCaptureQueue(),
      async enqueueInTx() {
        throw new Error("Queue unavailable");
      },
    },
  });
  try {
    const { token } = await pairDevice(app);
    const upload = async (meta: object, mimeType = "image/jpeg", duplicate = false) => {
      const body = new FormData();
      const encoded = JSON.stringify({ v: 1, inputKind: "image", ...meta });
      body.append("meta", encoded);
      body.append(
        "file",
        new Blob([Uint8Array.of(0xff, 0xd8, 0xff, 0xe0)], { type: mimeType }),
        "photo.jpg",
      );
      if (duplicate) body.append("meta", encoded);
      const request = new Request("https://example.test", { method: "PUT", body });
      const result = await app.inject({
        method: "PUT",
        url: `/v1/captures/${randomUUID()}`,
        headers: { ...bearer(token), "content-type": request.headers.get("content-type") ?? "" },
        payload: Buffer.from(await request.arrayBuffer()),
      });
      return result.statusCode;
    };
    expect(await upload({}, "image/png")).toBe(422);
    expect(await upload({ inputKind: "video" })).toBe(400);
    expect(await upload({ files: [{ ordinal: 1, role: "page" }] })).toBe(400);
    expect(await upload({ files: [{ ordinal: 0, role: "page", mimeType: "image/webp" }] })).toBe(
      400,
    );
    expect(await upload({}, "image/jpeg", true)).toBe(400);
    expect(await upload({})).toBe(500);
    expect(await readdir(root)).toEqual([".tmp"]);
    expect(await readdir(path.join(root, ".tmp"))).toEqual([]);
    expect(await integrationDb.prisma.asset.count()).toBe(0);
    expect(await integrationDb.prisma.capture.count()).toBe(0);
  } finally {
    await app.close();
    await rm(root, { force: true, recursive: true });
  }
});

it("keeps all ten page positions in a mixed share, including identical pages, and rejects an eleventh", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "forkcast-intake-"));
  const queue = createNoopCaptureQueue();
  const storage = createLocalStorage(root);
  const app = await buildIntegrationApp({ storage, captureQueue: queue });
  try {
    const { token } = await pairDevice(app);
    const upload = async (count: number) => {
      const body = new FormData();
      const files = Array.from({ length: count }, (_, ordinal) => ({
        ordinal,
        role: "page",
        mimeType: "image/jpeg",
      }));
      files.push({ ordinal: count, role: "voice", mimeType: "audio/webm;codecs=opus" });
      body.append("meta", JSON.stringify({ v: 1, inputKind: "audio", files }));
      for (let i = 0; i < count; i += 1) {
        body.append(
          "file",
          new Blob([Uint8Array.of(0xff, 0xd8, 0xff, 0xe0)], { type: "image/jpeg" }),
          `page-${i}.jpg`,
        );
      }
      body.append(
        "file",
        new Blob([Uint8Array.of(0x1a, 0x45, 0xdf, 0xa3)], { type: "audio/webm" }),
        "voice.webm",
      );
      const request = new Request("https://example.test", { method: "PUT", body });
      return app.inject({
        method: "PUT",
        url: `/v1/captures/${randomUUID()}`,
        headers: { ...bearer(token), "content-type": request.headers.get("content-type") ?? "" },
        payload: Buffer.from(await request.arrayBuffer()),
      });
    };
    expect((await upload(11)).statusCode).toBe(413);
    expect(await readdir(root)).toEqual([".tmp"]);
    const response = await upload(10);
    expect(response.statusCode, response.body).toBe(202);
    expect(queue.enqueuedHeavy).toEqual([true]);
    expect(await integrationDb.prisma.asset.count()).toBe(2);
    const evidence = await integrationDb.prisma.captureEvidence.findMany({
      orderBy: { ordinal: "asc" },
      select: { role: true, ordinal: true },
    });
    expect(evidence).toEqual([
      ...Array.from({ length: 10 }, (_, ordinal) => ({ ordinal, role: "page" })),
      { ordinal: 10, role: "voice" },
    ]);
    expect(await readdir(path.join(root, ".tmp"))).toEqual([]);
  } finally {
    await app.close();
    await rm(root, { force: true, recursive: true });
  }
});
