import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  captureDetailSchema,
  captureListResponseSchema,
  coverAssetResponseSchema,
  globalSearchResponseSchema,
  matchIngredientsResponseSchema,
  recipeViewSchema,
} from "@forkcast/core/contracts";
import sharp from "sharp";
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
import { createCaptureQueue } from "../../infra/adapters/queue/pg-boss-queue";
import { createLocalStorage } from "../../infra/adapters/storage/local-storage";
import { seedCatalog } from "../catalog/exposed";
import { processCaptureRun, runCaptureGc } from "./exposed";

const buildMultipartPayload = (
  meta: Record<string, unknown> | null,
  files: readonly {
    readonly fieldName: string;
    readonly filename: string;
    readonly contentType: string;
    readonly data: Buffer;
  }[] = [],
): { readonly payload: Buffer; readonly contentType: string } => {
  const boundary = `----ForkcastHardeningBoundary${randomUUID().replace(/-/g, "")}`;
  const chunks: Buffer[] = [];

  if (meta !== null) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="meta"\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(meta)}\r\n`,
      ),
    );
  }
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

const makeJpeg = (width: number, height: number, r: number, g: number, b: number) =>
  sharp({ create: { width, height, channels: 3, background: { r, g, b } } })
    .jpeg({ quality: 85 })
    .toBuffer();

const makeHarness = async (
  tmpMediaDir: string,
  overrides?: {
    readonly ai?: AiPort;
    readonly pageFetcher?: PageFetchPort;
    readonly transcription?: TranscriptionPort;
  },
) => {
  const config = integrationConfig();
  const storage = createLocalStorage(tmpMediaDir);
  const captureQueue = createNoopCaptureQueue();
  const imageProcessor = createImageProcessor();
  const videoProcessor = createVideoProcessor(config.media);
  const pageFetcher: PageFetchPort = overrides?.pageFetcher ?? {
    async fetchPage() {
      throw new Error("unused pageFetcher");
    },
  };
  const ai: AiPort = overrides?.ai ?? {
    enabled: false,
    async extractOrGenerateRecipe() {
      throw new Error("unused ai");
    },
  };
  const transcription: TranscriptionPort = overrides?.transcription ?? {
    enabled: false,
    async transcribe() {
      throw new Error("unused transcription");
    },
  };

  const app = await buildIntegrationApp({
    storage,
    pageFetcher,
    imageProcessor,
    videoProcessor,
    ai,
    transcription,
    captureQueue,
  });

  const deps: AppDeps = {
    config,
    db: integrationDb,
    storage,
    pageFetcher,
    imageProcessor,
    videoProcessor,
    ai,
    transcription,
    captureQueue,
  };

  return { app, deps, storage, captureQueue };
};

describe("audit P0/P1 backend & DB hardening", () => {
  let tmpMediaDir: string;

  beforeEach(async () => {
    tmpMediaDir = await mkdtemp(path.join(os.tmpdir(), "forkcast-audit-hardening-"));
  });

  afterEach(async () => {
    await rm(tmpMediaDir, { recursive: true, force: true });
  });

  it("cleans historical FR aliases on US spoons when reseeded so French spoons parse as metric (P1-16)", async () => {
    // Simulate a legacy DB that still carries old French aliases on US tbsp/tsp
    await integrationDb.prisma.unitAlias.createMany({
      data: [
        { unitId: "tbsp", lang: "fr", text: "c. à s.", isDisplay: false, isAbbrev: true },
        { unitId: "tbsp", lang: "fr", text: "càs", isDisplay: false, isAbbrev: true },
        { unitId: "tsp", lang: "fr", text: "c. à c.", isDisplay: false, isAbbrev: true },
        { unitId: "tsp", lang: "fr", text: "càc", isDisplay: false, isAbbrev: true },
      ],
      skipDuplicates: true,
    });

    await seedCatalog(integrationDb);

    const { app } = await makeHarness(tmpMediaDir);
    try {
      const { token } = await pairDevice(app);
      const res = await app.inject({
        method: "POST",
        url: "/v1/ingredients/match",
        headers: bearer(token),
        payload: {
          language: "fr",
          lines: ["1 c. à s. de sel", "1 c. à c. de levure", "100 g d'huile de truffe noire"],
        },
      });
      expect(res.statusCode).toBe(200);
      const body = matchIngredientsResponseSchema.parse(res.json());
      expect(body.items[0]?.unitId).toBe("tbsp_metric");
      expect(body.items[1]?.unitId).toBe("tsp_metric");
      // Compound partly-unmatched phrase must NOT auto-link (P0-17)
      expect(body.items[2]?.matchStatus).not.toBe("matched");
      expect(body.items[2]?.bestMatchId).toBeNull();
    } finally {
      await app.close();
    }
  });

  it("marks 0-ingredient recipes false for all dietary flags and persists atomic tags, collections & imageThumbhash on POST/PATCH /v1/recipes (P0-15, P0-17, P1-15, P1-24)", async () => {
    const { app } = await makeHarness(tmpMediaDir);
    try {
      const { token } = await pairDevice(app);

      // Upload a cover image
      const coverBuf = await makeJpeg(600, 400, 210, 140, 80);
      const coverMp = buildMultipartPayload(null, [
        { fieldName: "file", filename: "cover.jpg", contentType: "image/jpeg", data: coverBuf },
      ]);
      const coverRes = await app.inject({
        method: "POST",
        url: "/v1/assets/cover",
        headers: { ...bearer(token), "content-type": coverMp.contentType },
        payload: coverMp.payload,
      });
      expect(coverRes.statusCode).toBe(201);
      const cover = coverAssetResponseSchema.parse(coverRes.json());

      // Create tag & collection
      const tagRes = await app.inject({
        method: "POST",
        url: "/v1/tags",
        headers: bearer(token),
        payload: { name: "Rapide", kind: "custom" },
      });
      const tagId = (tagRes.json() as { id: string }).id;

      const colRes = await app.inject({
        method: "POST",
        url: "/v1/collections",
        headers: bearer(token),
        payload: { name: "Semaine", emoji: "🍲" },
      });
      const collectionId = (colRes.json() as { id: string }).id;

      // 1) Atomic POST /v1/recipes with 0 ingredients + tagIds + collectionIds + cover
      const createRes = await app.inject({
        method: "POST",
        url: "/v1/recipes",
        headers: bearer(token),
        payload: {
          title: "Recette Titre Seul",
          language: "fr",
          description: null,
          cuisine: "Française",
          servings: 2,
          servingsEstimated: false,
          yieldLabel: null,
          times: { prepMin: 5, cookMin: 10, totalMin: 15 },
          timesEstimated: false,
          groups: [{ title: null, lines: [] }],
          steps: [{ sectionTitle: null, text: "Servir chaud.", durationSec: null }],
          source: { kind: "web", url: "https://example.com/recette", author: "Chef" },
          origin: "manual",
          imageAssetId: cover.id,
          tagIds: [tagId],
          collectionIds: [collectionId],
        },
      });
      expect(createRes.statusCode, createRes.body).toBe(201);
      const created = recipeViewSchema.parse(createRes.json());
      expect(created.imageThumbhash).toBe(cover.thumbhash);
      expect(created.tags.map((t) => t.id)).toEqual([tagId]);
      expect(created.collections.map((c) => c.id)).toEqual([collectionId]);

      // Verify 0-ingredient recipe has ALL 4 dietary flags = false in recipe_search
      const searchFlags = await integrationDb.prisma.$queryRaw<
        {
          is_vegetarian: boolean;
          is_vegan: boolean;
          is_dairy_free: boolean;
          is_gluten_free: boolean;
        }[]
      >`
        SELECT "is_vegetarian", "is_vegan", "is_dairy_free", "is_gluten_free"
        FROM "recipe_search"
        WHERE "recipe_id" = ${created.id}::uuid
      `;
      expect(searchFlags[0]).toEqual({
        is_vegetarian: false,
        is_vegan: false,
        is_dairy_free: false,
        is_gluten_free: false,
      });

      // Verify GET /v1/recipes and GET /v1/search both return imageThumbhash
      const listRes = await app.inject({
        method: "GET",
        url: `/v1/recipes?tagId=${tagId}&collectionId=${collectionId}`,
        headers: bearer(token),
      });
      expect(listRes.statusCode).toBe(200);
      const listItems = (
        listRes.json() as { items: Array<{ id: string; imageThumbhash: string | null }> }
      ).items;
      expect(listItems).toHaveLength(1);
      expect(listItems[0]?.imageThumbhash).toBe(cover.thumbhash);

      const searchRes = await app.inject({
        method: "GET",
        url: "/v1/search?q=Titre%20Seul",
        headers: bearer(token),
      });
      expect(searchRes.statusCode).toBe(200);
      const searchBody = globalSearchResponseSchema.parse(searchRes.json());
      expect(searchBody.recipes[0]?.imageThumbhash).toBe(cover.thumbhash);

      // 2) Unknown cover imageAssetId returns dedicated cover error (NOT "unknown unitId/ingredientId")
      const badCoverRes = await app.inject({
        method: "POST",
        url: "/v1/recipes",
        headers: bearer(token),
        payload: {
          title: "Bad Cover",
          language: "fr",
          description: null,
          cuisine: null,
          servings: null,
          servingsEstimated: false,
          yieldLabel: null,
          times: { prepMin: null, cookMin: null, totalMin: null },
          timesEstimated: false,
          groups: [{ title: null, lines: [] }],
          steps: [],
          source: { kind: null, url: null, author: null },
          origin: "manual",
          imageAssetId: randomUUID(),
        },
      });
      expect(badCoverRes.statusCode).toBe(400);
      expect(String((badCoverRes.json() as { message: string }).message)).toMatch(/cover/i);
    } finally {
      await app.close();
    }
  });

  it("renews cover lease on deduplicated re-upload so preview & GC stay reliable (P1-15, P0-20)", async () => {
    const { app, storage } = await makeHarness(tmpMediaDir);
    try {
      const { token } = await pairDevice(app);
      const coverBuf = await makeJpeg(500, 500, 90, 170, 120);
      const mp = buildMultipartPayload(null, [
        { fieldName: "file", filename: "dish.jpg", contentType: "image/jpeg", data: coverBuf },
      ]);

      const firstUpload = await app.inject({
        method: "POST",
        url: "/v1/assets/cover",
        headers: { ...bearer(token), "content-type": mp.contentType },
        payload: mp.payload,
      });
      expect(firstUpload.statusCode).toBe(201);
      const first = coverAssetResponseSchema.parse(firstUpload.json());

      // Age createdAt to 48h ago and expire coverLeaseUntil -> preview must now return 404
      const oldDate = new Date(Date.now() - 48 * 60 * 60 * 1000);
      await integrationDb.prisma.asset.update({
        where: { id: first.id },
        data: { createdAt: oldDate, coverLeaseUntil: oldDate },
      });
      const expiredPreview = await app.inject({
        method: "GET",
        url: `/v1/assets/${first.id}?variant=card`,
        headers: bearer(token),
      });
      expect(expiredPreview.statusCode).toBe(404);

      // Re-upload identical bytes -> deduplicates to same ID AND renews coverLeaseUntil!
      const secondUpload = await app.inject({
        method: "POST",
        url: "/v1/assets/cover",
        headers: { ...bearer(token), "content-type": mp.contentType },
        payload: mp.payload,
      });
      expect(secondUpload.statusCode).toBe(201);
      const second = coverAssetResponseSchema.parse(secondUpload.json());
      expect(second.id).toBe(first.id);

      // Preview now works again (200) and GC does NOT delete the leased asset or its variants!
      const renewedPreview = await app.inject({
        method: "GET",
        url: `/v1/assets/${first.id}?variant=card`,
        headers: bearer(token),
      });
      expect(renewedPreview.statusCode).toBe(200);

      const gcResult = await runCaptureGc(integrationDb, storage);
      expect(gcResult.deletedAssets).toBe(0);
    } finally {
      await app.close();
    }
  });

  it("supports status=open pagination behind 52 newer committed captures, exposes duplicateRecipeId, and fetches server-side on thin client snapshots (P1-03, P1-21, P0-06)", async () => {
    const fetchSpy = vi.fn(async (url: string) => ({
      finalUrl: url,
      statusCode: 200,
      title: "Tarte au citron",
      description: "Recette complète",
      canonicalUrl: url,
      author: "Chef Julie",
      jsonLd: [
        JSON.stringify({
          "@context": "https://schema.org",
          "@type": "Recipe",
          name: "Tarte au citron",
          recipeIngredient: ["200 g farine", "3 citrons", "150 g sucre"],
          recipeInstructions: [{ "@type": "HowToStep", text: "Cuire 25 min à 180 °C." }],
        }),
      ],
      mainText: "200 g farine, 3 citrons, 150 g sucre. Cuire 25 min.",
    }));

    const { app, deps } = await makeHarness(tmpMediaDir, {
      pageFetcher: { fetchPage: fetchSpy },
    });

    try {
      const { token } = await pairDevice(app);

      // 1) Thin client snapshot (only title + canonicalUrl) MUST NOT suppress server fetch (P0-06)
      const thinCaptureId = randomUUID();
      const thinMp = buildMultipartPayload({
        v: 1,
        inputKind: "url",
        intent: "extract",
        url: "https://cuisine.example.com/tarte-citron",
        page: {
          title: "Tarte au citron",
          canonicalUrl: "https://cuisine.example.com/tarte-citron",
        },
      });
      const thinPut = await app.inject({
        method: "PUT",
        url: `/v1/captures/${thinCaptureId}`,
        headers: { ...bearer(token), "content-type": thinMp.contentType },
        payload: thinMp.payload,
      });
      expect(thinPut.statusCode).toBe(202);
      await processCaptureRun(deps, { captureId: thinCaptureId, runNo: 1 });
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      const thinDetail = captureDetailSchema.parse(
        (
          await app.inject({
            method: "GET",
            url: `/v1/captures/${thinCaptureId}`,
            headers: bearer(token),
          })
        ).json(),
      );
      expect(thinDetail.status).toBe("draft_ready");
      expect(thinDetail.draft?.title).toBe("Tarte au citron");

      // Commit the recipe, then capture the same URL to verify duplicateRecipeId (P1-21)
      const commitRes = await app.inject({
        method: "POST",
        url: `/v1/captures/${thinCaptureId}/commit`,
        headers: bearer(token),
        payload: {
          draftVersion: thinDetail.draftVersion,
          mode: "draft",
          recipe: thinDetail.draft,
        },
      });
      expect(commitRes.statusCode).toBe(201);
      const savedRecipeId = (commitRes.json() as { recipeId: string }).recipeId;

      const dupCaptureId = randomUUID();
      const dupMp = buildMultipartPayload({
        v: 1,
        inputKind: "url",
        intent: "extract",
        url: "https://cuisine.example.com/tarte-citron?utm_source=ig",
      });
      expect(
        (
          await app.inject({
            method: "PUT",
            url: `/v1/captures/${dupCaptureId}`,
            headers: { ...bearer(token), "content-type": dupMp.contentType },
            payload: dupMp.payload,
          })
        ).statusCode,
      ).toBe(202);
      await processCaptureRun(deps, { captureId: dupCaptureId, runNo: 1 });

      const dupDetail = captureDetailSchema.parse(
        (
          await app.inject({
            method: "GET",
            url: `/v1/captures/${dupCaptureId}`,
            headers: bearer(token),
          })
        ).json(),
      );
      expect(dupDetail.status).toBe("needs_input");
      expect(dupDetail.reasonCode).toBe("DUPLICATE_URL");
      expect(dupDetail.duplicateRecipeId).toBe(savedRecipeId);

      // 2) Create 52 newer committed captures above our open capture -> status=open must still return it! (P1-03)
      const now = Date.now();
      await integrationDb.prisma.capture.createMany({
        data: Array.from({ length: 52 }, (_, i) => ({
          id: randomUUID(),
          inputKind: "text",
          intent: "extract",
          status: "committed",
          createdAt: new Date(now + (i + 1) * 1000),
          updatedAt: new Date(now + (i + 1) * 1000),
        })),
      });

      const openRes = await app.inject({
        method: "GET",
        url: "/v1/captures?status=open&limit=50",
        headers: bearer(token),
      });
      expect(openRes.statusCode).toBe(200);
      const openBody = captureListResponseSchema.parse(openRes.json());
      expect(openBody.items.map((item) => item.id)).toContain(dupCaptureId);
      expect(
        openBody.items.every((item) => item.status !== "committed" && item.status !== "discarded"),
      ).toBe(true);
      expect(openBody.actionableCount).toBe(1);
    } finally {
      await app.close();
    }
  });

  it("guards supersession, skips broken inherited media and handles a transient retry", async () => {
    const queue = createCaptureQueue({
      databaseUrl: integrationConfig().databaseUrl,
      pollingIntervalSeconds: 0.5,
      retryDelaySeconds: 1,
    });
    const config = integrationConfig();
    const storage = createLocalStorage(tmpMediaDir);
    const imageProcessor = createImageProcessor();
    const videoProcessor = createVideoProcessor(config.media);

    let aiAttempt = 0;
    const transientAi: AiPort = {
      enabled: true,
      async extractOrGenerateRecipe(input) {
        if (input.evidenceText.includes("EMPTY_DRAFT_TEST")) {
          return {
            title: "Vide",
            language: "fr",
            description: null,
            cuisine: null,
            servings: null,
            servingsEstimated: false,
            yieldLabel: null,
            prepMin: null,
            cookMin: null,
            totalMin: null,
            timesEstimated: false,
            author: null,
            groups: [{ title: null, lines: [] }],
            steps: [],
            warnings: [],
          };
        }
        aiAttempt += 1;
        if (aiAttempt === 1) {
          throw new Error("Simulated transient upstream 503");
        }
        return {
          title: "Crêpes express",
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
          groups: [{ title: null, lines: ["200 g farine", "2 œufs", "400 ml lait"] }],
          steps: [{ sectionTitle: null, text: "Mélanger et cuire 10 min.", durationSec: 600 }],
          warnings: [],
        };
      },
    };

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
      imageProcessor,
      videoProcessor,
      ai: transientAi,
      transcription,
      captureQueue: queue,
    });
    const deps: AppDeps = {
      config,
      db: integrationDb,
      storage,
      pageFetcher,
      imageProcessor,
      videoProcessor,
      ai: transientAi,
      transcription,
      captureQueue: queue,
    };

    try {
      const { token } = await pairDevice(app);

      const emptyDraftId = randomUUID();
      const emptyMp = buildMultipartPayload({
        v: 1,
        inputKind: "text",
        intent: "extract",
        text: "EMPTY_DRAFT_TEST: 200 g farine, 3 œufs, 250 ml lait. Mélanger et cuire 10 min.",
      });
      expect(
        (
          await app.inject({
            method: "PUT",
            url: `/v1/captures/${emptyDraftId}`,
            headers: { ...bearer(token), "content-type": emptyMp.contentType },
            payload: emptyMp.payload,
          })
        ).statusCode,
      ).toBe(202);
      await processCaptureRun(deps, { captureId: emptyDraftId, runNo: 1 });
      const emptyDetail = captureDetailSchema.parse(
        (
          await app.inject({
            method: "GET",
            url: `/v1/captures/${emptyDraftId}`,
            headers: bearer(token),
          })
        ).json(),
      );
      expect(emptyDetail.status).toBe("needs_input");
      expect(emptyDetail.reasonCode).toBe("EXTRACTION_FAILED");

      // Audio intake sets 7-day expiresAt; superseding queued parent fails 409; superseding needs_input
      // parent with replacement text skips unconfigured audio & inherits expiresAt! (P0-12, P0-19)
      const audioParentId = randomUUID();
      const audioMp = buildMultipartPayload(
        {
          v: 1,
          inputKind: "audio",
          intent: "extract",
          files: [{ ordinal: 0, role: "voice_note", filename: "memo.mp3" }],
        },
        [
          {
            fieldName: "file0",
            filename: "memo.mp3",
            contentType: "audio/mpeg",
            data: Buffer.from("ID3-fake-mp3-audio-payload"),
          },
        ],
      );
      expect(
        (
          await app.inject({
            method: "PUT",
            url: `/v1/captures/${audioParentId}`,
            headers: { ...bearer(token), "content-type": audioMp.contentType },
            payload: audioMp.payload,
          })
        ).statusCode,
      ).toBe(202);

      // Audio evidence already has 7-day expiresAt at intake
      const audioEvBefore = await integrationDb.prisma.captureEvidence.findFirstOrThrow({
        where: { captureId: audioParentId, kind: "audio" },
      });
      expect(audioEvBefore.expiresAt).not.toBeNull();

      // Superseding while parent is still 'queued' -> 409 INVALID_TRANSITION
      const earlyChildMp = buildMultipartPayload({
        v: 1,
        inputKind: "text",
        intent: "extract",
        supersedesId: audioParentId,
        text: "200 g farine, 2 œufs, 400 ml lait. Mélanger et cuire 10 min.",
      });
      const earlyChildRes = await app.inject({
        method: "PUT",
        url: `/v1/captures/${randomUUID()}`,
        headers: { ...bearer(token), "content-type": earlyChildMp.contentType },
        payload: earlyChildMp.payload,
      });
      expect(earlyChildRes.statusCode).toBe(409);

      // Process parent -> needs_input (ASR_UNCONFIGURED), then supersede with replacement text -> succeeds!
      await processCaptureRun(deps, { captureId: audioParentId, runNo: 1 });
      const retryCaptureId = randomUUID();
      const retryChildMp = buildMultipartPayload({
        v: 1,
        inputKind: "text",
        intent: "extract",
        supersedesId: audioParentId,
        text: "200 g farine, 2 œufs, 400 ml lait. Mélanger et cuire 10 min.",
      });
      expect(
        (
          await app.inject({
            method: "PUT",
            url: `/v1/captures/${retryCaptureId}`,
            headers: { ...bearer(token), "content-type": retryChildMp.contentType },
            payload: retryChildMp.payload,
          })
        ).statusCode,
      ).toBe(202);

      // Inherited audio evidence preserves parent's expiresAt
      const inheritedEv = await integrationDb.prisma.captureEvidence.findFirstOrThrow({
        where: { captureId: retryCaptureId, kind: "audio" },
      });
      expect(inheritedEv.expiresAt?.getTime()).toBe(audioEvBefore.expiresAt?.getTime());

      // Real pg-boss transient retry: attempt 1 throws -> stays claimable -> attempt 2 succeeds! (P1-04)
      await queue.registerWorker(async (payload, jobContext) => {
        if (payload.captureId !== retryCaptureId) return;
        await processCaptureRun(deps, payload, jobContext);
      });

      const deadline = Date.now() + 15_000;
      let finalStatus = "queued";
      while (Date.now() < deadline) {
        const row = await integrationDb.prisma.capture.findUnique({
          where: { id: retryCaptureId },
          select: { status: true },
        });
        finalStatus = row?.status ?? "missing";
        if (finalStatus === "draft_ready" || finalStatus === "failed") break;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }

      expect(aiAttempt).toBe(2);
      expect(finalStatus).toBe("draft_ready");
    } finally {
      await queue.stop();
      await app.close();
    }
  }, 25_000);
});
