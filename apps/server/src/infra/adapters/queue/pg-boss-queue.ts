import { fromPrisma, PgBoss } from "pg-boss";
import type { Prisma } from "../../db/generated/client";
import {
  CAPTURE_DLQ_NAME,
  CAPTURE_GC_QUEUE_NAME,
  CAPTURE_HEAVY_QUEUE_NAME,
  CAPTURE_QUEUE_NAME,
  type CaptureJobContext,
  type CaptureJobPayload,
  type CaptureQueuePort,
} from "./port";

const LIGHT_RETRY_LIMIT = 2;
const HEAVY_RETRY_LIMIT = 1;

export interface PgBossQueueOptions {
  readonly databaseUrl: string;
  readonly schema?: string;
  readonly pollingIntervalSeconds?: number;
  readonly retryDelaySeconds?: number;
  readonly onError?: (error: Error) => void;
}

export const createCaptureQueue = (options: PgBossQueueOptions): CaptureQueuePort => {
  const boss = new PgBoss({
    connectionString: options.databaseUrl,
    schema: options.schema ?? "pgboss",
  });

  // Always attach an error listener so transient Postgres disconnects never crash Node.
  boss.on("error", (error: Error) => {
    options.onError?.(error);
  });

  let started = false;
  let queuesReady = false;

  const ensureStarted = async (): Promise<void> => {
    if (!started) {
      await boss.start();
      started = true;
    }
    if (!queuesReady) {
      const retryDelay = options.retryDelaySeconds ?? 5;
      await boss.createQueue(CAPTURE_DLQ_NAME);
      await boss.createQueue(CAPTURE_QUEUE_NAME, {
        deadLetter: CAPTURE_DLQ_NAME,
        retryLimit: LIGHT_RETRY_LIMIT,
        retryDelay,
        expireInSeconds: 300,
      });
      await boss.createQueue(CAPTURE_HEAVY_QUEUE_NAME, {
        deadLetter: CAPTURE_DLQ_NAME,
        retryLimit: HEAVY_RETRY_LIMIT,
        retryDelay: options.retryDelaySeconds ?? 10,
        expireInSeconds: 600,
      });
      await boss.createQueue(CAPTURE_GC_QUEUE_NAME, {
        retryLimit: 1,
        retryDelay: 60,
        expireInSeconds: 1800,
      });
      queuesReady = true;
    }
  };

  return {
    start: ensureStarted,

    async stop(): Promise<void> {
      if (!started) return;
      started = false;
      queuesReady = false;
      await boss.stop({ graceful: true, timeout: 50_000 });
    },

    async enqueueInTx(
      tx: Prisma.TransactionClient,
      payload: CaptureJobPayload,
      enqueueOptions?: { readonly heavy?: boolean },
    ): Promise<string> {
      await ensureStarted();
      const queueName = enqueueOptions?.heavy ? CAPTURE_HEAVY_QUEUE_NAME : CAPTURE_QUEUE_NAME;
      const singletonKey = `${payload.captureId}:run:${payload.runNo}`;
      const jobId = await boss.send(queueName, payload, {
        db: fromPrisma(tx),
        singletonKey,
      });
      if (jobId === null) throw new Error("Capture job was not enqueued");
      return jobId;
    },

    async registerWorker(
      handler: (payload: CaptureJobPayload, context: CaptureJobContext) => Promise<void>,
      workerOptions?: {
        readonly concurrency?: number;
        readonly heavyConcurrency?: number;
        readonly onDeadLetter?: (payload: CaptureJobPayload) => Promise<void>;
      },
    ): Promise<void> {
      await ensureStarted();
      const pollingIntervalSeconds = options.pollingIntervalSeconds ?? 1;
      const register = async (name: string, localConcurrency: number) => {
        const opts = { includeMetadata: true, localConcurrency, pollingIntervalSeconds } as const;
        await boss.work<CaptureJobPayload, void, typeof opts>(name, opts, async (jobs) => {
          for (const job of jobs) {
            await handler(job.data, {
              retryCount: job.retryCount,
              retryLimit: job.retryLimit,
              isFinalAttempt: job.retryCount >= job.retryLimit,
              signal: job.signal,
            });
          }
        });
      };
      await register(CAPTURE_QUEUE_NAME, workerOptions?.concurrency ?? 2);
      await register(CAPTURE_HEAVY_QUEUE_NAME, workerOptions?.heavyConcurrency ?? 1);
      if (workerOptions?.onDeadLetter !== undefined) {
        const onDeadLetter = workerOptions.onDeadLetter;
        await boss.work<CaptureJobPayload>(
          CAPTURE_DLQ_NAME,
          {
            localConcurrency: 1,
            pollingIntervalSeconds,
          },
          async (jobs) => {
            for (const job of jobs) {
              await onDeadLetter(job.data);
            }
          },
        );
      }
    },

    async registerNightlyGc(handler: () => Promise<void>, cron = "0 3 * * *"): Promise<void> {
      await ensureStarted();
      await boss.schedule(CAPTURE_GC_QUEUE_NAME, cron, {});
      await boss.work(
        CAPTURE_GC_QUEUE_NAME,
        {
          localConcurrency: 1,
          pollingIntervalSeconds: options.pollingIntervalSeconds ?? 5,
        },
        async () => {
          await handler();
        },
      );
    },
  };
};
