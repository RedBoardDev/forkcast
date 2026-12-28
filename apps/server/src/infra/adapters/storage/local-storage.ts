import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { lstat, mkdir, readdir, rename, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { type Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { ERROR_CODES } from "@forkcast/core/contracts";
import { AppError } from "../../../kit/errors/app-error";
import type { StagedBlob, StoragePort, StorageReadRange, StorageStat, StoredBlob } from "./port";

const STORAGE_KEY_RE = /^media\/[0-9a-f]{2}\/[0-9a-f]{64}$/;

const resolveSafePath = (rootDir: string, storageKey: string): string => {
  if (!STORAGE_KEY_RE.test(storageKey)) {
    throw new AppError({
      code: ERROR_CODES.VALIDATION,
      status: 400,
      message: "Invalid storage key",
    });
  }
  const resolvedRoot = path.resolve(rootDir);
  const fullPath = path.resolve(resolvedRoot, storageKey);
  if (!fullPath.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new AppError({
      code: ERROR_CODES.VALIDATION,
      status: 400,
      message: "Storage path escapes media root",
    });
  }
  return fullPath;
};

const safeUnlink = async (filePath: string): Promise<void> => {
  try {
    await unlink(filePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
};

export const createLocalStorage = (baseDir: string): StoragePort => {
  const rootDir = path.resolve(baseDir);
  const tmpDir = path.join(rootDir, ".tmp");
  const inFlight = new Set<string>();

  const stageStream = async (stream: Readable, maxBytes: number): Promise<StagedBlob> => {
    await mkdir(tmpDir, { recursive: true, mode: 0o700 });
    const tmpPath = path.join(tmpDir, `${randomUUID()}.part`);

    const hash = createHash("sha256");
    const header = Buffer.alloc(32);
    let bytes = 0;

    const meter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        if (bytes < header.length) chunk.copy(header, bytes);
        bytes += chunk.length;
        if (bytes > maxBytes) {
          callback(
            new AppError({
              code: ERROR_CODES.CAPTURE_TOO_LARGE,
              status: 413,
              message: `Uploaded file exceeds maximum allowed size (${maxBytes} bytes)`,
            }),
          );
          return;
        }
        hash.update(chunk);
        callback(null, chunk);
      },
    });

    inFlight.add(tmpPath);
    try {
      await pipeline(stream, meter, createWriteStream(tmpPath, { flags: "wx", mode: 0o600 }));
      if (bytes <= 0) {
        throw new AppError({
          code: ERROR_CODES.VALIDATION,
          status: 400,
          message: "Uploaded file is empty",
        });
      }

      const sha256 = hash.digest("hex");
      const storageKey = `media/${sha256.slice(0, 2)}/${sha256}`;
      const finalPath = resolveSafePath(rootDir, storageKey);
      let published = false;
      return {
        sha256,
        bytes,
        storageKey,
        header: header.subarray(0, bytes),
        // Publish only while the matching database advisory lock excludes asset GC.
        async publish() {
          if (published) return;
          await mkdir(path.dirname(finalPath), { recursive: true });
          await rename(tmpPath, finalPath);
          published = true;
        },
        async [Symbol.asyncDispose]() {
          inFlight.delete(tmpPath);
          if (!published) await safeUnlink(tmpPath);
        },
      };
    } catch (error) {
      inFlight.delete(tmpPath);
      await safeUnlink(tmpPath);
      throw error;
    }
  };

  return {
    async sweepStaged(cutoff, dryRun) {
      let expiredUploads = 0;
      let reclaimedBytes = 0;
      let storageErrors = 0;
      const names = await readdir(tmpDir).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return [];
        throw error;
      });
      for (const name of names) {
        if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.part$/.test(name)) continue;
        const tmpPath = path.join(tmpDir, name);
        if (inFlight.has(tmpPath)) continue;
        try {
          const info = await lstat(tmpPath);
          if (!info.isFile() || info.mtime >= cutoff) continue;
          if (!dryRun) await unlink(tmpPath);
          expiredUploads += 1;
          reclaimedBytes += info.size;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") storageErrors += 1;
        }
      }
      return { expiredUploads, reclaimedBytes, storageErrors };
    },

    stageStream,
    async putStream(stream: Readable, maxBytes: number): Promise<StoredBlob> {
      await using staged = await stageStream(stream, maxBytes);
      await staged.publish();
      return { sha256: staged.sha256, bytes: staged.bytes, storageKey: staged.storageKey };
    },

    openReadStream(storageKey: string, range?: StorageReadRange): Readable {
      const fullPath = resolveSafePath(rootDir, storageKey);
      return createReadStream(
        fullPath,
        range === undefined
          ? undefined
          : { start: range.start, ...(range.end === undefined ? {} : { end: range.end }) },
      );
    },

    async stat(storageKey: string): Promise<StorageStat | null> {
      const fullPath = resolveSafePath(rootDir, storageKey);
      try {
        const info = await stat(fullPath);
        return { bytes: info.size };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    },

    async remove(storageKey: string): Promise<void> {
      const fullPath = resolveSafePath(rootDir, storageKey);
      await safeUnlink(fullPath);
    },
  };
};
