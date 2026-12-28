import type { Readable } from "node:stream";

export interface StoredBlob {
  readonly sha256: string;
  readonly bytes: number;
  readonly storageKey: string;
}

export interface StagedBlob extends StoredBlob, AsyncDisposable {
  readonly header: Buffer;
  publish(): Promise<void>;
}

export interface StorageStat {
  readonly bytes: number;
}

export interface StorageReadRange {
  readonly start: number;
  readonly end?: number;
}

export interface StoragePort {
  sweepStaged(
    cutoff: Date,
    dryRun: boolean,
  ): Promise<{
    readonly expiredUploads: number;
    readonly reclaimedBytes: number;
    readonly storageErrors: number;
  }>;
  stageStream(stream: Readable, maxBytes: number): Promise<StagedBlob>;
  putStream(stream: Readable, maxBytes: number): Promise<StoredBlob>;
  openReadStream(storageKey: string, range?: StorageReadRange): Readable;
  stat(storageKey: string): Promise<StorageStat | null>;
  remove(storageKey: string): Promise<void>;
}
