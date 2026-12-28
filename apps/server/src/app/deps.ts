import type { FastifyInstance } from "fastify";
import type { AiPort, FridgeVisionPort, TranscriptionPort } from "../infra/adapters/ai/port";
import type { PageFetchPort } from "../infra/adapters/http/port";
import type { ImageProcessorPort, VideoProcessorPort } from "../infra/adapters/media/port";
import type { CaptureQueuePort } from "../infra/adapters/queue/port";
import type { StoragePort } from "../infra/adapters/storage/port";
import type { SKaupatDirectory, StorePort } from "../infra/adapters/stores/port";
import type { Config } from "../infra/config/env";
import type { Database } from "../infra/db/port";

export interface CaptureAdapters {
  readonly storage: StoragePort;
  readonly pageFetcher: PageFetchPort;
  readonly imageProcessor: ImageProcessorPort;
  readonly videoProcessor: VideoProcessorPort;
  readonly ai: AiPort;
  readonly transcription: TranscriptionPort;
  readonly captureQueue: CaptureQueuePort;
}

export interface AppDeps extends CaptureAdapters {
  readonly config: Config;
  readonly db: Database;
}

export interface AppDepsInput extends Partial<CaptureAdapters> {
  readonly fridgeVision?: FridgeVisionPort;
  readonly grocer?: StorePort & SKaupatDirectory;
  readonly config: Config;
  readonly db: Database;
}

export type AppModule = (app: FastifyInstance, deps: AppDeps) => void | Promise<void>;
