import { randomUUID } from "node:crypto";
import type { CaptureJobPayload, CaptureQueuePort } from "../infra/adapters/queue/port";
import { type Config, type EnvSource, parseEnv } from "../infra/config/env";
import { createPrismaClient } from "../infra/db/client";
import type { Database } from "../infra/db/port";

export const testConfig = (overrides: EnvSource = {}): Config =>
  parseEnv(
    {
      FORKCAST_DATABASE_URL: "postgresql://localhost/test",
      FORKCAST_PUBLIC_URL: "http://localhost:8080",
      FORKCAST_SECRET_KEY: "test-secret-test-secret-test-secret-0",
      FORKCAST_AI_PROVIDER: "anthropic",
      FORKCAST_AI_API_KEY: "test-ai-key",
      FORKCAST_ASR_PROVIDER: "openai-compatible",
      FORKCAST_ASR_API_KEY: "test-asr-key",
      FORKCAST_LOG_LEVEL: "silent",
      FORKCAST_CAPTURE_WORKERS_ENABLED: "false",
      ...overrides,
    },
    () => {
      throw new Error("no secret files in tests");
    },
  );

export const fakeDb = (overrides: Partial<Database> = {}): Database => ({
  prisma: createPrismaClient("postgresql://localhost:1/unreachable"),
  ping: async () => {},
  findInstance: async () => ({ id: "018f0000-0000-7000-8000-000000000000" }),
  close: async () => {},
  ...overrides,
});

export const createNoopCaptureQueue = (): CaptureQueuePort & {
  readonly enqueued: CaptureJobPayload[];
  readonly enqueuedHeavy: boolean[];
} => {
  const enqueued: CaptureJobPayload[] = [];
  const enqueuedHeavy: boolean[] = [];
  return {
    enqueued,
    enqueuedHeavy,
    async start() {},
    async stop() {},
    async enqueueInTx(_tx, payload, options) {
      enqueued.push(payload);
      enqueuedHeavy.push(options?.heavy === true);
      return randomUUID();
    },
    async registerWorker() {},
    async registerNightlyGc() {},
  };
};
