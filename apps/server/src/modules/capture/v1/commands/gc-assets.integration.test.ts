import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { integrationDb as db } from "../../../../app/integration-support/database";
import { createLocalStorage } from "../../../../infra/adapters/storage/local-storage";
import { runCaptureGc } from "./gc-assets";

const old = new Date(Date.now() - 100 * 24 * 60 * 60 * 1000);

describe("capture GC", () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "forkcast-gc-"));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  const addImage = async (label: string) => {
    const blob = await createLocalStorage(root).putStream(
      Readable.from([Buffer.from(label)]),
      1024,
    );
    return db.prisma.asset.create({ data: { ...blob, mimeType: "image/jpeg", createdAt: old } });
  };

  it("preserves retryable failures, provenance photos and variants after capture retention", async () => {
    const original = await addImage("original");
    const thumb = await addImage("thumb");
    const failed = await addImage("failed");
    await db.prisma.assetVariant.create({
      data: { parentId: original.id, childId: thumb.id, variant: "thumb", transformRev: 1 },
    });
    const recipe = await db.prisma.recipe.create({
      data: { title: "Cake", language: "en", origin: "captured" },
    });
    await db.prisma.recipeProvenance.create({
      data: {
        id: randomUUID(),
        recipeId: recipe.id,
        kind: "image",
        assetId: original.id,
        ordinal: 0,
        createdAt: old,
      },
    });

    for (const [status, image] of [
      ["failed", failed],
      ["committed", original],
    ] as const) {
      await db.prisma.capture.create({
        data: {
          id: randomUUID(),
          inputKind: "image",
          status,
          updatedAt: old,
          createdAt: old,
          evidence: {
            create: {
              kind: "image",
              partKey: "file:0",
              ordinal: 0,
              role: "page",
              assetId: image.id,
            },
          },
        },
      });
    }
    const storage = createLocalStorage(root);
    for (const dryRun of [true, false]) {
      expect(await runCaptureGc(db, storage, { dryRun })).toMatchObject({
        expiredCapturesPurged: 1,
        deletedAssets: 0,
        storageErrors: 0,
      });
    }
    expect(await db.prisma.capture.findMany({ select: { status: true } })).toEqual([
      { status: "failed" },
    ]);
    expect(await db.prisma.asset.count()).toBe(3);
    await db.prisma.recipe.delete({ where: { id: recipe.id } });
    expect(await runCaptureGc(db, storage)).toMatchObject({ deletedAssets: 2 });
    expect(await storage.stat(failed.storageKey)).not.toBeNull();
  });

  it("retains the asset row on unlink failure and retries next run", async () => {
    const orphan = await addImage("orphan");
    const storage = createLocalStorage(root);
    const blocked = await runCaptureGc(db, {
      ...storage,
      async remove() {
        throw new Error("Read-only disk");
      },
    });
    expect(blocked).toMatchObject({ deletedAssets: 0, reclaimedBytes: 0, storageErrors: 1 });
    expect(await db.prisma.asset.count()).toBe(1);
    expect(await storage.stat(orphan.storageKey)).not.toBeNull();
    expect(await runCaptureGc(db, storage)).toMatchObject({ deletedAssets: 1, storageErrors: 0 });
    expect(await storage.stat(orphan.storageKey)).toBeNull();
  });
});
