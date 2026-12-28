import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLocalStorage } from "./local-storage";

describe("local media staging", () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "forkcast-staging-"));
  });
  afterEach(async () => {
    await rm(root, { force: true, recursive: true });
  });

  it("only publishes complete bytes and reads the header across chunk boundaries", async () => {
    const storage = createLocalStorage(root);
    const data = Buffer.from("RIFF1234WEBP");
    {
      await using staged = await storage.stageStream(
        Readable.from([data.subarray(0, 3), data.subarray(3)]),
        data.length,
      );
      expect(staged.header).toEqual(data);
      expect(await storage.stat(staged.storageKey)).toBeNull();
      await staged.publish();
      expect(await buffer(storage.openReadStream(staged.storageKey))).toEqual(data);
    }
    expect(await readdir(path.join(root, ".tmp"))).toEqual([]);
  });

  it("survives GC between hashing and publication, even if a duplicate upload rolls back", async () => {
    const storage = createLocalStorage(root);
    const data = Buffer.from("same bytes");
    const previous = await storage.putStream(Readable.from([data]), data.length);
    {
      await using staged = await storage.stageStream(Readable.from([data]), data.length);
      await using duplicate = await storage.stageStream(Readable.from([data]), data.length);
      expect(duplicate.storageKey).toBe(previous.storageKey);
      await storage.remove(previous.storageKey);
      await staged.publish();
    }
    expect(await buffer(storage.openReadStream(previous.storageKey))).toEqual(data);
    expect(await readdir(path.join(root, ".tmp"))).toEqual([]);
  });

  it("cleans up empty, over-budget and interrupted streams", async () => {
    const storage = createLocalStorage(root);
    await expect(storage.stageStream(Readable.from([]), 10)).rejects.toMatchObject({ status: 400 });
    await expect(storage.stageStream(Readable.from(["first", "second"]), 10)).rejects.toMatchObject(
      { status: 413 },
    );

    async function* interrupted() {
      yield Buffer.from("start");
      throw new Error("Request closed");
    }

    await expect(storage.stageStream(Readable.from(interrupted()), 10)).rejects.toThrow(
      "Request closed",
    );
    expect(await readdir(root)).toEqual([".tmp"]);
    expect(await readdir(path.join(root, ".tmp"))).toEqual([]);
  });

  it("only sweeps abandoned upload files and leaves in-flight and unrelated files alone", async () => {
    const storage = createLocalStorage(root);
    const cutoff = new Date(Date.now() - 60 * 60 * 1000);
    expect(await storage.sweepStaged(cutoff, false)).toMatchObject({ expiredUploads: 0 });
    await using active = await storage.stageStream(Readable.from(["active"]), 10);
    const dir = path.join(root, ".tmp");
    const abandoned = `${randomUUID()}.part`;
    const recent = `${randomUUID()}.part`;
    await writeFile(path.join(dir, abandoned), "abandoned");
    await writeFile(path.join(dir, "unrelated.part"), "other");
    for (const name of await readdir(dir)) {
      await utimes(path.join(dir, name), 1, 1);
    }
    await writeFile(path.join(dir, recent), "recent");
    for (const dryRun of [true, false]) {
      expect(await storage.sweepStaged(cutoff, dryRun)).toEqual({
        expiredUploads: 1,
        reclaimedBytes: 9,
        storageErrors: 0,
      });
    }
    await active.publish();
    expect((await readdir(dir)).sort()).toEqual([recent, "unrelated.part"].sort());
  });
});
