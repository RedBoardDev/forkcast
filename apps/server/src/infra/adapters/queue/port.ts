import type { Prisma } from "../../db/generated/client";

export const CAPTURE_QUEUE_NAME = "capture";
export const CAPTURE_HEAVY_QUEUE_NAME = "capture-heavy";
export const CAPTURE_DLQ_NAME = "capture-dead-letter";
export const CAPTURE_GC_QUEUE_NAME = "capture-gc";

export interface CaptureJobPayload {
  readonly captureId: string;
  readonly runNo: number;
  readonly allowDuplicate?: boolean | undefined;
}

export interface CaptureJobContext {
  readonly retryCount: number;
  readonly retryLimit: number;
  readonly isFinalAttempt: boolean;
  readonly signal?: AbortSignal | undefined;
}

export interface CaptureQueuePort {
  start(): Promise<void>;
  stop(): Promise<void>;
  enqueueInTx(
    tx: Prisma.TransactionClient,
    payload: CaptureJobPayload,
    options?: { readonly heavy?: boolean },
  ): Promise<string>;
  registerWorker(
    handler: (payload: CaptureJobPayload, context: CaptureJobContext) => Promise<void>,
    options?: {
      readonly concurrency?: number;
      readonly heavyConcurrency?: number;
      readonly onDeadLetter?: (payload: CaptureJobPayload) => Promise<void>;
    },
  ): Promise<void>;
  registerNightlyGc(handler: () => Promise<void>, cron?: string): Promise<void>;
}
