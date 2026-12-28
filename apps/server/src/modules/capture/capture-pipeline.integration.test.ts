import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  captureCommitResponseSchema,
  captureDetailSchema,
  captureEvidenceResponseSchema,
  captureListResponseSchema,
  captureSummarySchema,
  globalSearchResponseSchema,
} from "@forkcast/core/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppDeps } from "../../app/deps";
import { integrationConfig } from "../../app/integration-support/config";
import { buildIntegrationApp, integrationDb } from "../../app/integration-support/database";
import { bearer, pairDevice } from "../../app/integration-support/pairing";
import { createNoopCaptureQueue } from "../../app/test-support";
import type { AiPort, TranscriptionPort } from "../../infra/adapters/ai/port";
import type { PageFetchPort } from "../../infra/adapters/http/port";
import { createImageProcessor } from "../../infra/adapters/media/image-processor";
import { createVideoProcessor } from "../../infra/adapters/media/video-processor";
import { createLocalStorage } from "../../infra/adapters/storage/local-storage";
import { processCaptureRun } from "./exposed";

const buildMultipartPayload = (
  meta: Record<string, unknown>,
  files: readonly {
    readonly fieldName: string;
    readonly filename: string;
    readonly contentType: string;
    readonly data: Buffer;
  }[] = [],
): { readonly payload: Buffer; readonly contentType: string } => {
  const boundary = `----ForkcastBoundary${randomUUID().replace(/-/g, "")}`;
  const chunks: Buffer[] = [];

  chunks.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="meta"\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(meta)}\r\n`,
    ),
  );

  for (const file of files) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${file.fieldName}"; filename="${file.filename}"\r\nContent-Type: ${file.contentType}\r\n\r\n`,
      ),
    );
    chunks.push(file.data);
    chunks.push(Buffer.from("\r\n"));
  }

  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return {
    payload: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
};

describe("capture engine end-to-end pipelines", () => {
  let tmpMediaDir: string;

  beforeEach(async () => {
    tmpMediaDir = await mkdtemp(path.join(os.tmpdir(), "forkcast-c2a-media-"));
  });

  afterEach(async () => {
    await rm(tmpMediaDir, { recursive: true, force: true });
  });

  it("imports web JSON-LD URL with 0 AI calls, replays PUT/commit idempotently, indexes into search, and detects duplicate URLs", async () => {
    const aiSpy = vi.fn();
    const fakeAi: AiPort = {
      enabled: true,
      async extractOrGenerateRecipe(input) {
        aiSpy(input);
        throw new Error("AI should not be called for complete JSON-LD");
      },
    };
    const fakePageFetcher: PageFetchPort = {
      async fetchPage(url) {
        return {
          finalUrl: url,
          statusCode: 200,
          title: "Velouté de Potimarron",
          description: "Un velouté d'automne.",
          canonicalUrl: url,
          author: "Chef Marie",
          jsonLd: [
            JSON.stringify({
              "@context": "https://schema.org",
              "@type": "Recipe",
              name: "Velouté de Potimarron",
              inLanguage: "fr",
              author: { "@type": "Person", name: "Chef Marie" },
              prepTime: "PT15M",
              cookTime: "PT25M",
              recipeYield: "4 personnes",
              recipeIngredient: ["800 g potimarron", "2 tomates", "1 oignon", "1 pincée de sel"],
              recipeInstructions: [
                { "@type": "HowToStep", text: "Couper le potimarron et l'oignon." },
                { "@type": "HowToStep", text: "Cuire 25 min puis mixer." },
              ],
            }),
          ],
          mainText: "Velouté de potimarron pour 4 personnes.",
        };
      },
    };

    const config = integrationConfig();
    const storage = createLocalStorage(tmpMediaDir);
    const captureQueue = createNoopCaptureQueue();
    const transcription: TranscriptionPort = {
      enabled: false,
      async transcribe() {
        throw new Error("unused");
      },
    };

    const app = await buildIntegrationApp({
      storage,
      pageFetcher: fakePageFetcher,
      imageProcessor: createImageProcessor(),
      videoProcessor: createVideoProcessor(config.media),
      ai: fakeAi,
      transcription,
      captureQueue,
    });
    const deps: AppDeps = {
      config,
      db: integrationDb,
      storage,
      pageFetcher: fakePageFetcher,
      imageProcessor: createImageProcessor(),
      videoProcessor: createVideoProcessor(config.media),
      ai: fakeAi,
      transcription,
      captureQueue,
    };

    try {
      const { token } = await pairDevice(app);
      const captureId = randomUUID();
      const url = "https://cuisine.example.com/veloute-potimarron/?utm_source=test";
      const mp = buildMultipartPayload({ v: 1, inputKind: "url", intent: "extract", url });

      // First PUT -> 202 queued
      const put1 = await app.inject({
        method: "PUT",
        url: `/v1/captures/${captureId}`,
        headers: { ...bearer(token), "content-type": mp.contentType },
        payload: mp.payload,
      });
      expect(put1.statusCode, put1.body).toBe(202);
      const createdSummary = captureSummarySchema.parse(put1.json());
      expect(createdSummary.status).toBe("queued");
      expect(captureQueue.enqueued).toHaveLength(1);

      // Idempotent replay PUT -> 200
      const put2 = await app.inject({
        method: "PUT",
        url: `/v1/captures/${captureId}`,
        headers: { ...bearer(token), "content-type": mp.contentType },
        payload: mp.payload,
      });
      expect(put2.statusCode).toBe(200);
      expect(captureQueue.enqueued).toHaveLength(1);

      // Execute pipeline worker
      await processCaptureRun(deps, { captureId, runNo: 1 });
      expect(aiSpy).not.toHaveBeenCalled();

      const detailRes = await app.inject({
        method: "GET",
        url: `/v1/captures/${captureId}`,
        headers: bearer(token),
      });
      expect(detailRes.statusCode).toBe(200);
      const detail = captureDetailSchema.parse(detailRes.json());
      expect(detail.status).toBe("draft_ready");
      expect(detail.draftVersion).toBe(1);
      expect(detail.draft?.title).toBe("Velouté de Potimarron");
      expect(detail.draft?.groups[0]?.lines[1]?.matchStatus).toBe("matched");

      // List captures includes actionableCount = 1
      const listRes = await app.inject({
        method: "GET",
        url: "/v1/captures?actionableOnly=true",
        headers: bearer(token),
      });
      expect(listRes.statusCode).toBe(200);
      const list = captureListResponseSchema.parse(listRes.json());
      expect(list.actionableCount).toBe(1);
      expect(list.items[0]?.id).toBe(captureId);

      // Commit -> 201
      const draft = detail.draft;
      expect(draft).not.toBeNull();
      if (draft === null) return;

      const commit1 = await app.inject({
        method: "POST",
        url: `/v1/captures/${captureId}/commit`,
        headers: bearer(token),
        payload: { draftVersion: detail.draftVersion, mode: "draft", recipe: draft },
      });
      expect(commit1.statusCode).toBe(201);
      const committed = captureCommitResponseSchema.parse(commit1.json());
      expect(committed.recipe.title).toBe("Velouté de Potimarron");

      // Idempotent commit replay -> 200 with same recipeId
      const commit2 = await app.inject({
        method: "POST",
        url: `/v1/captures/${captureId}/commit`,
        headers: bearer(token),
        payload: { draftVersion: detail.draftVersion, mode: "draft", recipe: draft },
      });
      expect(commit2.statusCode).toBe(200);
      expect(captureCommitResponseSchema.parse(commit2.json()).recipeId).toBe(committed.recipeId);

      // Immediately searchable via GET /v1/search!
      const searchRes = await app.inject({
        method: "GET",
        url: "/v1/search?q=Potimarron",
        headers: bearer(token),
      });
      expect(searchRes.statusCode).toBe(200);
      const search = globalSearchResponseSchema.parse(searchRes.json());
      expect(search.recipes.some((item) => item.id === committed.recipeId)).toBe(true);

      // Second capture with same canonical URL -> DUPLICATE_URL, then retry with allowDuplicate succeeds
      const dupId = randomUUID();
      const dupMp = buildMultipartPayload({
        v: 1,
        inputKind: "url",
        intent: "extract",
        url: "https://cuisine.example.com/veloute-potimarron#top",
      });
      const dupPut = await app.inject({
        method: "PUT",
        url: `/v1/captures/${dupId}`,
        headers: { ...bearer(token), "content-type": dupMp.contentType },
        payload: dupMp.payload,
      });
      expect(dupPut.statusCode).toBe(202);
      await processCaptureRun(deps, { captureId: dupId, runNo: 1 });

      const dupDetail = captureDetailSchema.parse(
        (
          await app.inject({
            method: "GET",
            url: `/v1/captures/${dupId}`,
            headers: bearer(token),
          })
        ).json(),
      );
      expect(dupDetail.status).toBe("needs_input");
      expect(dupDetail.reasonCode).toBe("DUPLICATE_URL");

      const retryRes = await app.inject({
        method: "POST",
        url: `/v1/captures/${dupId}/retry`,
        headers: bearer(token),
        payload: { expectedRunNo: 1, allowDuplicate: true },
      });
      expect(retryRes.statusCode).toBe(202);
      await processCaptureRun(deps, { captureId: dupId, runNo: 2, allowDuplicate: true });
      const afterRetry = captureDetailSchema.parse(
        (
          await app.inject({
            method: "GET",
            url: `/v1/captures/${dupId}`,
            headers: bearer(token),
          })
        ).json(),
      );
      expect(afterRetry.status).toBe("draft_ready");
    } finally {
      await app.close();
    }
  });

  it("extracts raw text via AI, verifies numeric facts, and writes a capture revision on commit", async () => {
    const fakeAi: AiPort = {
      enabled: true,
      async extractOrGenerateRecipe() {
        return {
          title: "Omelette aux herbes",
          language: "fr",
          description: "Omelette baveuse",
          cuisine: "Française",
          servings: 2,
          servingsEstimated: false,
          yieldLabel: null,
          prepMin: 5,
          cookMin: 5,
          totalMin: 10,
          timesEstimated: false,
          author: null,
          groups: [
            {
              title: null,
              // 3 œufs is corroborated, 180 g beurre is NOT (180 °C is a temperature!)
              lines: ["3 œufs", "180 g beurre", "1 pincée de sel"],
            },
          ],
          steps: [
            { sectionTitle: null, text: "Battre les œufs et cuire 5 min.", durationSec: 300 },
          ],
          warnings: [],
        };
      },
    };
    const config = integrationConfig();
    const storage = createLocalStorage(tmpMediaDir);
    const captureQueue = createNoopCaptureQueue();
    const pageFetcher: PageFetchPort = {
      async fetchPage() {
        throw new Error("unused");
      },
    };
    const transcription: TranscriptionPort = {
      enabled: false,
      async transcribe() {
        throw new Error("unused");
      },
    };

    const app = await buildIntegrationApp({
      storage,
      pageFetcher,
      imageProcessor: createImageProcessor(),
      videoProcessor: createVideoProcessor(config.media),
      ai: fakeAi,
      transcription,
      captureQueue,
    });
    const deps: AppDeps = {
      config,
      db: integrationDb,
      storage,
      pageFetcher,
      imageProcessor: createImageProcessor(),
      videoProcessor: createVideoProcessor(config.media),
      ai: fakeAi,
      transcription,
      captureQueue,
    };

    try {
      const { token } = await pairDevice(app);
      const captureId = randomUUID();
      const mp = buildMultipartPayload({
        v: 1,
        inputKind: "text",
        intent: "extract",
        text: "Pour 2 personnes. 3 œufs, du beurre, 1 pincée de sel. Préchauffer à 180 °C, battre et cuire 5 min (préparation 5 min).",
      });

      const putRes = await app.inject({
        method: "PUT",
        url: `/v1/captures/${captureId}`,
        headers: { ...bearer(token), "content-type": mp.contentType },
        payload: mp.payload,
      });
      expect(putRes.statusCode).toBe(202);

      await processCaptureRun(deps, { captureId, runNo: 1 });

      const detail = captureDetailSchema.parse(
        (
          await app.inject({
            method: "GET",
            url: `/v1/captures/${captureId}`,
            headers: bearer(token),
          })
        ).json(),
      );
      expect(detail.status).toBe("draft_ready");
      const lines = detail.draft?.groups[0]?.lines ?? [];
      expect(lines[0]?.qtyOrigin).toBe("source"); // 3 œufs confirmed
      expect(lines[1]?.qtyOrigin).toBe("estimated"); // 180 g NOT proved by 180 °C!

      const draft = detail.draft;
      expect(draft).not.toBeNull();
      if (draft === null) return;

      const commitRes = await app.inject({
        method: "POST",
        url: `/v1/captures/${captureId}/commit`,
        headers: bearer(token),
        payload: { draftVersion: detail.draftVersion, mode: "draft", recipe: draft },
      });
      expect(commitRes.statusCode).toBe(201);
      const committed = captureCommitResponseSchema.parse(commitRes.json());

      const revisions = await integrationDb.prisma.recipeRevision.findMany({
        where: { recipeId: committed.recipeId },
      });
      expect(revisions).toHaveLength(1);
      expect(revisions[0]?.kind).toBe("capture");
    } finally {
      await app.close();
    }
  });

  it("handles Instagram login wall -> needs_input -> supersession inheriting URL & discarding parent -> draft_ready", async () => {
    const fakePageFetcher: PageFetchPort = {
      async fetchPage(url) {
        return {
          finalUrl: url,
          statusCode: 200,
          title: "Instagram",
          description: "Log in to Instagram to see photos and videos.",
          canonicalUrl: null,
          author: null,
          jsonLd: [],
          mainText: "Log in to Instagram. Create an account to continue.",
        };
      },
    };
    const fakeAi: AiPort = {
      enabled: true,
      async extractOrGenerateRecipe() {
        return {
          title: "Pâtes au citron IG",
          language: "fr",
          description: null,
          cuisine: "Italienne",
          servings: 2,
          servingsEstimated: false,
          yieldLabel: null,
          prepMin: 5,
          cookMin: 10,
          totalMin: 15,
          timesEstimated: false,
          author: "@chef_ig",
          groups: [{ title: null, lines: ["250 g pâtes", "2 citrons", "50 g parmesan"] }],
          steps: [
            { sectionTitle: null, text: "Cuire les pâtes 10 min et mélanger.", durationSec: 600 },
          ],
          warnings: [],
        };
      },
    };
    const config = integrationConfig();
    const storage = createLocalStorage(tmpMediaDir);
    const captureQueue = createNoopCaptureQueue();
    const transcription: TranscriptionPort = {
      enabled: false,
      async transcribe() {
        throw new Error("unused");
      },
    };

    const app = await buildIntegrationApp({
      storage,
      pageFetcher: fakePageFetcher,
      imageProcessor: createImageProcessor(),
      videoProcessor: createVideoProcessor(config.media),
      ai: fakeAi,
      transcription,
      captureQueue,
    });
    const deps: AppDeps = {
      config,
      db: integrationDb,
      storage,
      pageFetcher: fakePageFetcher,
      imageProcessor: createImageProcessor(),
      videoProcessor: createVideoProcessor(config.media),
      ai: fakeAi,
      transcription,
      captureQueue,
    };

    try {
      const { token } = await pairDevice(app);
      const igUrl = "https://www.instagram.com/reel/CxRecipe123/?igsh=tracker";
      const parentId = randomUUID();
      const parentMp = buildMultipartPayload({
        v: 1,
        inputKind: "url",
        intent: "extract",
        url: igUrl,
      });

      const parentPut = await app.inject({
        method: "PUT",
        url: `/v1/captures/${parentId}`,
        headers: { ...bearer(token), "content-type": parentMp.contentType },
        payload: parentMp.payload,
      });
      expect(parentPut.statusCode).toBe(202);
      await processCaptureRun(deps, { captureId: parentId, runNo: 1 });

      const parentDetail = captureDetailSchema.parse(
        (
          await app.inject({
            method: "GET",
            url: `/v1/captures/${parentId}`,
            headers: bearer(token),
          })
        ).json(),
      );
      expect(parentDetail.status).toBe("needs_input");
      expect(parentDetail.reasonCode).toBe("LOGIN_WALL");

      // Supersede with pasted Instagram caption
      const childId = randomUUID();
      const childMp = buildMultipartPayload({
        v: 1,
        inputKind: "text",
        intent: "extract",
        supersedesId: parentId,
        text: "Pâtes au citron pour 2 personnes:\n- 250 g pâtes\n- 2 citrons\n- 50 g parmesan\nCuire les pâtes 10 min puis mélanger avec le citron et le parmesan.",
      });
      const childPut = await app.inject({
        method: "PUT",
        url: `/v1/captures/${childId}`,
        headers: { ...bearer(token), "content-type": childMp.contentType },
        payload: childMp.payload,
      });
      expect(childPut.statusCode).toBe(202);
      const childSummary = captureSummarySchema.parse(childPut.json());
      expect(childSummary.supersedesId).toBe(parentId);
      expect(childSummary.sourceUrl).toBe(igUrl);

      // Branching supersession must be rejected with 409
      const branchMp = buildMultipartPayload({
        v: 1,
        inputKind: "text",
        intent: "extract",
        supersedesId: parentId,
        text: "Another attempt",
      });
      const branchPut = await app.inject({
        method: "PUT",
        url: `/v1/captures/${randomUUID()}`,
        headers: { ...bearer(token), "content-type": branchMp.contentType },
        payload: branchMp.payload,
      });
      expect(branchPut.statusCode).toBe(409);

      // Parent is now discarded
      const parentAfter = captureDetailSchema.parse(
        (
          await app.inject({
            method: "GET",
            url: `/v1/captures/${parentId}`,
            headers: bearer(token),
          })
        ).json(),
      );
      expect(parentAfter.status).toBe("discarded");

      // Run child capture -> draft_ready with inherited IG source URL!
      await processCaptureRun(deps, { captureId: childId, runNo: 1 });
      const childDetail = captureDetailSchema.parse(
        (
          await app.inject({
            method: "GET",
            url: `/v1/captures/${childId}`,
            headers: bearer(token),
          })
        ).json(),
      );
      expect(childDetail.status).toBe("draft_ready");
      expect(childDetail.draft?.source.url).toBe(igUrl);
      expect(childDetail.draft?.source.kind).toBe("social");
    } finally {
      await app.close();
    }
  });

  it("handles generated drafts, audio transcription and discarding a subsequent import", async () => {
    const aiSpy = vi.fn();
    const fakeAi: AiPort = {
      enabled: true,
      async extractOrGenerateRecipe(input) {
        aiSpy(input);
        return {
          title: input.intent === "generate" ? "Curry de pois chiches express" : "Soupe vocale",
          language: "fr",
          description: "Simple et rapide",
          cuisine: "Maison",
          servings: 4,
          servingsEstimated: false,
          yieldLabel: null,
          prepMin: 10,
          cookMin: 20,
          totalMin: 30,
          timesEstimated: false,
          author: null,
          groups: [
            {
              title: null,
              lines: ["400 g pois chiches", "2 tomates", "1 oignon", "sel"],
            },
          ],
          steps: [{ sectionTitle: null, text: "Mijoter 20 min.", durationSec: 1200 }],
          warnings: [],
        };
      },
    };
    const fakeTranscription: TranscriptionPort = {
      enabled: true,
      async transcribe() {
        return {
          text: "Alors tu mets 400 g de pois chiches, 2 tomates, 2 oignons pardon 1 oignon, du sel et tu fais mijoter 20 minutes.",
          language: "fr",
          durationSec: 18,
          segments: [{ startSec: 0, endSec: 18, text: "Alors tu mets 400 g de pois chiches..." }],
        };
      },
    };

    const config = integrationConfig();
    const storage = createLocalStorage(tmpMediaDir);
    const captureQueue = createNoopCaptureQueue();
    const pageFetcher: PageFetchPort = {
      async fetchPage() {
        throw new Error("unused");
      },
    };

    const app = await buildIntegrationApp({
      storage,
      pageFetcher,
      imageProcessor: createImageProcessor(),
      videoProcessor: createVideoProcessor(config.media),
      ai: fakeAi,
      transcription: fakeTranscription,
      captureQueue,
    });
    const deps: AppDeps = {
      config,
      db: integrationDb,
      storage,
      pageFetcher,
      imageProcessor: createImageProcessor(),
      videoProcessor: createVideoProcessor(config.media),
      ai: fakeAi,
      transcription: fakeTranscription,
      captureQueue,
    };

    try {
      const { token } = await pairDevice(app);

      // 1) Prompt capture (intent: "generate")
      const promptId = randomUUID();
      const promptMp = buildMultipartPayload({
        v: 1,
        inputKind: "prompt",
        intent: "generate",
        text: "Un curry de pois chiches rapide pour 4 personnes",
      });
      const promptPut = await app.inject({
        method: "PUT",
        url: `/v1/captures/${promptId}`,
        headers: { ...bearer(token), "content-type": promptMp.contentType },
        payload: promptMp.payload,
      });
      expect(promptPut.statusCode).toBe(202);
      await processCaptureRun(deps, { captureId: promptId, runNo: 1 });

      const promptDetail = captureDetailSchema.parse(
        (
          await app.inject({
            method: "GET",
            url: `/v1/captures/${promptId}`,
            headers: bearer(token),
          })
        ).json(),
      );
      expect(promptDetail.status).toBe("draft_ready");
      expect(promptDetail.draft?.origin).toBe("ai_generated");
      expect(promptDetail.draft?.servingsEstimated).toBe(true);
      expect(promptDetail.draft?.timesEstimated).toBe(true);
      const genLines = promptDetail.draft?.groups[0]?.lines ?? [];
      expect(genLines[0]?.qtyOrigin).toBe("estimated"); // 400 g -> estimated
      expect(genLines[3]?.qtyOrigin).toBe("unspecified"); // sel (null qty) -> unspecified

      // 2) Voice audio multipart upload -> asset streaming + auth guard + ASR + AI -> commit
      const audioId = randomUUID();
      const fakeAudioBytes = Buffer.from("ID3-fake-mp3-audio-payload-for-test");
      const audioMp = buildMultipartPayload(
        {
          v: 1,
          inputKind: "audio",
          intent: "extract",
          localeHint: "fr",
          files: [{ ordinal: 0, role: "voice_note", filename: "recette.mp3" }],
        },
        [
          {
            fieldName: "file0",
            filename: "recette.mp3",
            contentType: "audio/mpeg",
            data: fakeAudioBytes,
          },
        ],
      );
      const audioPut = await app.inject({
        method: "PUT",
        url: `/v1/captures/${audioId}`,
        headers: { ...bearer(token), "content-type": audioMp.contentType },
        payload: audioMp.payload,
      });
      expect(audioPut.statusCode).toBe(202);

      const evRes = await app.inject({
        method: "GET",
        url: `/v1/captures/${audioId}/evidence`,
        headers: bearer(token),
      });
      expect(evRes.statusCode).toBe(200);
      const ev = captureEvidenceResponseSchema.parse(evRes.json());
      const assetId = ev.items.find((item) => item.kind === "audio")?.asset?.id;
      expect(assetId).toBeTruthy();

      // Unauthenticated GET /v1/assets/:id -> 401
      const unauthAsset = await app.inject({
        method: "GET",
        url: `/v1/assets/${assetId}`,
      });
      expect(unauthAsset.statusCode).toBe(401);

      // Authenticated GET /v1/assets/:id streams exact bytes with nosniff
      const authAsset = await app.inject({
        method: "GET",
        url: `/v1/assets/${assetId}`,
        headers: bearer(token),
      });
      expect(authAsset.statusCode).toBe(200);
      expect(authAsset.headers["x-content-type-options"]).toBe("nosniff");
      expect(authAsset.rawPayload.equals(fakeAudioBytes)).toBe(true);

      await processCaptureRun(deps, { captureId: audioId, runNo: 1 });
      const audioDetail = captureDetailSchema.parse(
        (
          await app.inject({
            method: "GET",
            url: `/v1/captures/${audioId}`,
            headers: bearer(token),
          })
        ).json(),
      );
      expect(audioDetail.status).toBe("draft_ready");
      expect(audioDetail.evidenceSummary.some((item) => item.kind === "transcript")).toBe(true);

      const audioDraft = audioDetail.draft;
      expect(audioDraft).not.toBeNull();
      if (audioDraft !== null) {
        const commitAudio = await app.inject({
          method: "POST",
          url: `/v1/captures/${audioId}/commit`,
          headers: bearer(token),
          payload: { draftVersion: audioDetail.draftVersion, mode: "draft", recipe: audioDraft },
        });
        expect(commitAudio.statusCode).toBe(201);
      }

      const callsBeforeImport = aiSpy.mock.calls.length;
      const nextId = randomUUID();
      const nextMp = buildMultipartPayload({
        v: 1,
        inputKind: "prompt",
        intent: "generate",
        text: "Un gâteau aux pommes",
      });
      const nextPut = await app.inject({
        method: "PUT",
        url: `/v1/captures/${nextId}`,
        headers: { ...bearer(token), "content-type": nextMp.contentType },
        payload: nextMp.payload,
      });
      expect(nextPut.statusCode).toBe(202);

      await processCaptureRun(deps, { captureId: nextId, runNo: 1 });
      expect(aiSpy.mock.calls.length).toBe(callsBeforeImport + 1);

      const nextDetail = captureDetailSchema.parse(
        (
          await app.inject({
            method: "GET",
            url: `/v1/captures/${nextId}`,
            headers: bearer(token),
          })
        ).json(),
      );
      expect(nextDetail.status).toBe("draft_ready");
      expect(nextDetail.reasonCode).toBeNull();

      // DELETE /v1/captures/:id discards the capture cleanly -> 204
      const delRes = await app.inject({
        method: "DELETE",
        url: `/v1/captures/${nextId}`,
        headers: bearer(token),
      });
      expect(delRes.statusCode).toBe(204);
    } finally {
      await app.close();
    }
  });
});
