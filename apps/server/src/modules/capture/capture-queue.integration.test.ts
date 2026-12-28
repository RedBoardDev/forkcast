import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app/build-app";
import { integrationConfig } from "../../app/integration-support/config";
import { integrationDb } from "../../app/integration-support/database";
import { bearer, pairDevice } from "../../app/integration-support/pairing";
import { createAiAdapter } from "../../infra/adapters/ai/ai-adapter";
import { createTranscriptionAdapter } from "../../infra/adapters/ai/transcription-adapter";
import { createGuardedPageFetcher } from "../../infra/adapters/http/page-fetcher";
import { createImageProcessor } from "../../infra/adapters/media/image-processor";
import { createVideoProcessor } from "../../infra/adapters/media/video-processor";
import { createCaptureQueue } from "../../infra/adapters/queue/pg-boss-queue";
import { createLocalStorage } from "../../infra/adapters/storage/local-storage";
import { processCaptureRun } from "./exposed";

const config = integrationConfig();
const queue = createCaptureQueue({
  databaseUrl: config.databaseUrl,
  pollingIntervalSeconds: 0.5,
});

const countPgBossJobsForCapture = async (captureId: string): Promise<number> => {
  const rows = await integrationDb.prisma.$queryRaw<{ count: bigint }[]>`
    SELECT COUNT(*)::bigint AS count
    FROM pgboss.job
    WHERE data->>'captureId' = ${captureId}
  `;
  return Number(rows[0]?.count ?? 0n);
};

describe("pg-boss transactional atomicity and attempt fencing", () => {
  beforeAll(async () => {
    await queue.start();
  });

  afterAll(async () => {
    await queue.stop();
  });

  it("enqueues durably on an API instance with no local workers", async () => {
    const app = await buildApp({
      config: { ...config, role: "api", captureWorkersEnabled: false },
      db: integrationDb,
    });
    try {
      const { token } = await pairDevice(app);
      const captureId = randomUUID();
      const body = new FormData();
      body.append(
        "meta",
        JSON.stringify({ v: 1, inputKind: "text", text: "2 eggs, 1 tbsp butter. Whisk and cook." }),
      );
      const request = new Request("https://example.test", { method: "PUT", body });
      const result = await app.inject({
        method: "PUT",
        url: `/v1/captures/${captureId}`,
        headers: { ...bearer(token), "content-type": request.headers.get("content-type") ?? "" },
        payload: Buffer.from(await request.arrayBuffer()),
      });
      expect(result.statusCode).toBe(202);
      expect(await countPgBossJobsForCapture(captureId)).toBe(1);
    } finally {
      await app.close();
    }
  });

  it("commits pg-boss job atomically with Prisma tx and leaves zero jobs on rollback", async () => {
    const rolledBackId = randomUUID();
    await expect(
      integrationDb.prisma.$transaction(async (tx) => {
        await tx.capture.create({
          data: {
            id: rolledBackId,
            inputKind: "text",
            intent: "extract",
            status: "queued",
          },
        });
        await queue.enqueueInTx(tx, { captureId: rolledBackId, runNo: 1 });
        throw new Error("Simulated failure after enqueue");
      }),
    ).rejects.toThrow("Simulated failure after enqueue");

    expect(
      await integrationDb.prisma.capture.findUnique({ where: { id: rolledBackId } }),
    ).toBeNull();
    expect(await countPgBossJobsForCapture(rolledBackId)).toBe(0);

    const committedId = randomUUID();
    const jobId = await integrationDb.prisma.$transaction(async (tx) => {
      await tx.capture.create({
        data: {
          id: committedId,
          inputKind: "text",
          intent: "extract",
          status: "queued",
        },
      });
      return queue.enqueueInTx(tx, { captureId: committedId, runNo: 1 });
    });

    expect(jobId).toBeTruthy();
    expect(await countPgBossJobsForCapture(committedId)).toBe(1);
  });

  it("prevents a stale run or attempt from overwriting a newer draft or discarded capture", async () => {
    const captureId = randomUUID();
    await integrationDb.prisma.capture.create({
      data: {
        id: captureId,
        inputKind: "text",
        intent: "extract",
        status: "queued",
        runNo: 2,
        attemptToken: 3,
      },
    });
    await integrationDb.prisma.captureEvidence.create({
      data: {
        captureId,
        partKey: "input",
        ordinal: 0,
        kind: "user_text",
        role: "primary_text",
        textContent: "200 g farine, 3 oeufs, 250 ml lait. Mélanger et cuire 10 min.",
      },
    });

    const deps = {
      config,
      db: integrationDb,
      storage: createLocalStorage(config.mediaDir),
      pageFetcher: createGuardedPageFetcher(),
      imageProcessor: createImageProcessor(),
      videoProcessor: createVideoProcessor(config.media),
      ai: createAiAdapter(config.ai),
      transcription: createTranscriptionAdapter(config.asr),
      captureQueue: queue,
    };

    // Stale runNo = 1 must be a complete no-op (row stays queued, runNo = 2, attemptToken = 3).
    await processCaptureRun(deps, { captureId, runNo: 1 });
    const afterStaleRun = await integrationDb.prisma.capture.findUniqueOrThrow({
      where: { id: captureId },
    });
    expect(afterStaleRun.status).toBe("queued");
    expect(afterStaleRun.runNo).toBe(2);
    expect(afterStaleRun.attemptToken).toBe(3);

    // Concurrent discard while a slow AI call is in flight fences out the stale attempt write.
    let resolveAi!: () => void;
    const aiStarted = new Promise<void>((resolve) => {
      resolveAi = resolve;
    });
    let releaseAi!: () => void;
    const aiGate = new Promise<void>((resolve) => {
      releaseAi = resolve;
    });

    const slowDeps = {
      ...deps,
      ai: {
        enabled: true,
        async extractOrGenerateRecipe() {
          resolveAi();
          await aiGate;
          return {
            title: "Stale Draft",
            language: "fr",
            description: null,
            cuisine: null,
            servings: 4,
            servingsEstimated: false,
            yieldLabel: null,
            prepMin: 5,
            cookMin: 10,
            totalMin: 15,
            timesEstimated: false,
            author: null,
            groups: [{ title: null, lines: ["200 g farine", "3 oeufs", "250 ml lait"] }],
            steps: [{ sectionTitle: null, text: "Cuire 10 min.", durationSec: 600 }],
            warnings: [],
          };
        },
      },
    };

    const inFlight = processCaptureRun(slowDeps, { captureId, runNo: 2 });
    await aiStarted;

    // Discard capture while worker is mid-flight, bumping attemptToken.
    await integrationDb.prisma.capture.update({
      where: { id: captureId },
      data: { status: "discarded", attemptToken: { increment: 1 } },
    });
    releaseAi();
    await inFlight;

    const finalRow = await integrationDb.prisma.capture.findUniqueOrThrow({
      where: { id: captureId },
    });
    expect(finalRow.status).toBe("discarded");
    expect(finalRow.draftVersion).toBe(0);
    expect(finalRow.draftJson).toBeNull();
  });
});
