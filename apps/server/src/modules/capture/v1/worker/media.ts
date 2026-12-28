import { createWriteStream } from "node:fs";
import { chmod, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buffer } from "node:stream/consumers";
import { pipeline } from "node:stream/promises";
import type { VideoProcessorPort } from "../../../../infra/adapters/media/port";
import type { StoragePort } from "../../../../infra/adapters/storage/port";
import type { AssetRef } from "../domain/evidence";
import type { VideoReader } from "../sources/video/acquire";

export type ImageBytes = { readonly data: Buffer; readonly mimeType: string };

export const imageBuffers = (storage: Pick<StoragePort, "stat" | "openReadStream">) => {
  const cache = new Map<string, ImageBytes>();
  return {
    remember(id: string, image: ImageBytes) {
      cache.set(id, image);
    },
    async load(asset: AssetRef): Promise<ImageBytes | null> {
      const cached = cache.get(asset.id);
      if (cached) return cached;
      if (!(await storage.stat(asset.storageKey))) return null;
      const data = await buffer(storage.openReadStream(asset.storageKey));
      return { data, mimeType: asset.mimeType };
    },
  };
};

export const videoDecoder = (
  storage: Pick<StoragePort, "stat" | "openReadStream">,
  processor: Pick<VideoProcessorPort, "processVideo">,
  checkCurrent: () => Promise<void>,
  signal: AbortSignal | undefined,
): Pick<VideoReader, "exists" | "decode"> => ({
  exists: async (asset) => (await storage.stat(asset.storageKey)) !== null,
  async decode(asset) {
    if (!(await storage.stat(asset.storageKey))) return null;
    await checkCurrent();
    const dir = await mkdtemp(path.join(os.tmpdir(), "forkcast-vidin-"));
    try {
      await chmod(dir, 0o700);
      const inputPath = path.join(dir, "input.bin");
      await pipeline(
        storage.openReadStream(asset.storageKey),
        createWriteStream(inputPath, { flags: "wx", mode: 0o600 }),
        { signal },
      );
      return await processor.processVideo({ inputPath, signal });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
});
