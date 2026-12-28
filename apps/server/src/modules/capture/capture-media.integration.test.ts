import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { promisify } from "node:util";
import {
  captureCommitResponseSchema,
  captureDetailSchema,
  captureEvidenceResponseSchema,
  coverAssetResponseSchema,
  getRecipeProvenance,
  recipeViewSchema,
} from "@forkcast/core/contracts";
import sharp from "sharp";
import { thumbHashToRGBA } from "thumbhash";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppDeps } from "../../app/deps";
import { integrationConfig } from "../../app/integration-support/config";
import { buildIntegrationApp, integrationDb } from "../../app/integration-support/database";
import { bearer, pairDevice } from "../../app/integration-support/pairing";
import { createNoopCaptureQueue } from "../../app/test-support";
import type { AiPort, AiRecipeInput, TranscriptionPort } from "../../infra/adapters/ai/port";
import type { PageFetchPort } from "../../infra/adapters/http/port";
import { createImageProcessor } from "../../infra/adapters/media/image-processor";
import { createVideoProcessor } from "../../infra/adapters/media/video-processor";
import { createLocalStorage } from "../../infra/adapters/storage/local-storage";
import { processCaptureRun, runCaptureGc } from "./exposed";

const execFileAsync = promisify(execFile);

const buildMultipartPayload = (
  meta: Record<string, unknown> | null,
  files: readonly {
    readonly fieldName: string;
    readonly filename: string;
    readonly contentType: string;
    readonly data: Buffer;
  }[] = [],
): { readonly payload: Buffer; readonly contentType: string } => {
  const boundary = `----ForkcastMediaBoundary${randomUUID().replace(/-/g, "")}`;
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

const makeSyntheticExifJpeg = (
  width: number,
  height: number,
  color: { readonly r: number; readonly g: number; readonly b: number },
): Promise<Buffer> =>
  sharp({
    create: { width, height, channels: 3, background: color },
  })
    .withExif({
      IFD0: { Make: "ForkcastTestCam", Model: "PrivateModel" },
      IFD3: { GPSLatitudeRef: "N" },
    })
    .withMetadata({ orientation: 6 })
    .jpeg({ quality: 88 })
    .toBuffer();

describe("capture media pipeline (vision photos, video keyframes, covers & GC)", () => {
  let tmpMediaDir: string;
  let tmpWorkDir: string;

  beforeEach(async () => {
    tmpMediaDir = await mkdtemp(path.join(os.tmpdir(), "forkcast-c3a-media-"));
    tmpWorkDir = await mkdtemp(path.join(os.tmpdir(), "forkcast-c3a-work-"));
  });

  afterEach(async () => {
    await rm(tmpMediaDir, { recursive: true, force: true });
    await rm(tmpWorkDir, { recursive: true, force: true });
  });

  it("normalizes 2 multi-page JPEG photos (strips EXIF, builds variants & thumbhash), serves ?variant=thumb, passes ordered images + 1-time escalation to AiPort, and commits", async () => {
    const aiCalls: AiRecipeInput[] = [];
    const fakeAi: AiPort = {
      enabled: true,
      canEscalate: true,
      async extractOrGenerateRecipe(input) {
        aiCalls.push(input);
        const isEscalated = input.escalate === true;
        return {
          title: isEscalated ? "Tarte aux pommes de Mamie" : "Tarte aux pommes (brouillon)",
          language: "fr",
          description: "Recette photographiée sur deux pages.",
          cuisine: "Française",
          servings: 6,
          servingsEstimated: false,
          yieldLabel: null,
          prepMin: 20,
          cookMin: 35,
          totalMin: 55,
          timesEstimated: false,
          author: null,
          groups: [
            {
              title: "Pâte & garniture",
              lines: ["250 g farine", "125 g beurre", "4 pommes", "½ c. à c. cannelle"],
            },
          ],
          steps: [
            {
              sectionTitle: null,
              text: "Préparer la pâte et foncer le moule.",
              durationSec: null,
            },
            { sectionTitle: null, text: "Cuire 35 min à 180 °C.", durationSec: 2100 },
          ],
          warnings: isEscalated ? [] : ["Handwritten digit on page 2 was blurry"],
          unreadableHandwriting: !isEscalated,
          uncertainLines: isEscalated ? ["½ c. à c. cannelle"] : [],
        };
      },
    };

    const config = integrationConfig();
    const storage = createLocalStorage(tmpMediaDir);
    const captureQueue = createNoopCaptureQueue();
    const imageProcessor = createImageProcessor();
    const videoProcessor = createVideoProcessor(config.media);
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
      ai: fakeAi,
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
      ai: fakeAi,
      transcription,
      captureQueue,
    };

    try {
      const { token } = await pairDevice(app);
      const page1 = await makeSyntheticExifJpeg(2400, 1400, { r: 220, g: 180, b: 140 });
      const page2 = await makeSyntheticExifJpeg(1600, 1200, { r: 140, g: 180, b: 220 });

      const captureId = randomUUID();
      const mp = buildMultipartPayload(
        {
          v: 1,
          inputKind: "image",
          intent: "extract",
          localeHint: "fr",
          note: "Pages 42-43 du cahier",
          files: [
            { ordinal: 0, role: "page", filename: "page1.jpg" },
            { ordinal: 1, role: "page", filename: "page2.jpg" },
          ],
        },
        [
          { fieldName: "file0", filename: "page1.jpg", contentType: "image/jpeg", data: page1 },
          { fieldName: "file1", filename: "page2.jpg", contentType: "image/jpeg", data: page2 },
        ],
      );

      const putRes = await app.inject({
        method: "PUT",
        url: `/v1/captures/${captureId}`,
        headers: { ...bearer(token), "content-type": mp.contentType },
        payload: mp.payload,
      });
      expect(putRes.statusCode, putRes.body).toBe(202);

      await processCaptureRun(deps, { captureId, runNo: 1 });

      // First vision pass reported unreadableHandwriting -> triggered exactly 1 escalation pass!
      expect(aiCalls).toHaveLength(2);
      expect(aiCalls[0]?.escalate).toBeUndefined();
      expect(aiCalls[1]?.escalate).toBe(true);
      expect(aiCalls[0]?.mediaMode).toBe("photo_pages");
      expect(aiCalls[0]?.images).toHaveLength(2);
      expect(aiCalls[0]?.images?.[0]?.label).toBe("Page 1");
      expect(aiCalls[0]?.images?.[1]?.label).toBe("Page 2");

      // Inspect stored evidence assets -> normalized, thumbhash populated, variants exist.
      const evRes = await app.inject({
        method: "GET",
        url: `/v1/captures/${captureId}/evidence`,
        headers: bearer(token),
      });
      expect(evRes.statusCode).toBe(200);
      const evBody = captureEvidenceResponseSchema.parse(evRes.json());
      const imageItems = evBody.items.filter((item) => item.kind === "image");
      expect(imageItems).toHaveLength(2);

      const firstAsset = imageItems[0]?.asset;
      expect(firstAsset).not.toBeNull();
      expect(firstAsset?.width).toBeLessThanOrEqual(2048);
      expect(firstAsset?.height).toBe(2048); // rotated from 2400x1400 -> 1400x2400 -> capped 2048
      expect(firstAsset?.thumbhash).toBeTruthy();
      if (firstAsset?.thumbhash) {
        const decoded = thumbHashToRGBA(Buffer.from(firstAsset.thumbhash, "base64"));
        expect(decoded.w).toBeGreaterThan(0);
      }

      // GET /v1/assets/:id streams EXIF-stripped normalized image.
      const fullRes = await app.inject({
        method: "GET",
        url: `/v1/assets/${firstAsset?.id}`,
        headers: bearer(token),
      });
      expect(fullRes.statusCode).toBe(200);
      const fullMeta = await sharp(fullRes.rawPayload).metadata();
      expect(fullMeta.exif).toBeUndefined();
      expect(fullMeta.orientation).toBeUndefined();
      expect(fullMeta.height).toBe(2048);

      // GET /v1/assets/:id?variant=thumb streams the 320px WebP variant.
      const thumbRes = await app.inject({
        method: "GET",
        url: `/v1/assets/${firstAsset?.id}?variant=thumb`,
        headers: bearer(token),
      });
      expect(thumbRes.statusCode).toBe(200);
      expect(thumbRes.headers["content-type"]).toBe("image/webp");
      const thumbMeta = await sharp(thumbRes.rawPayload).metadata();
      expect(Math.max(thumbMeta.width ?? 0, thumbMeta.height ?? 0)).toBe(320);

      // Capture is draft_ready with escalated title & uncertain line marked estimated.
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
      expect(detail.draft?.title).toBe("Tarte aux pommes de Mamie");
      const lines = detail.draft?.groups[0]?.lines ?? [];
      expect(lines[0]?.qtyOrigin).toBe("source");
      expect(lines[3]?.qtyOrigin).toBe("estimated");

      // Commit succeeds!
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
      const { recipe } = captureCommitResponseSchema.parse(commitRes.json());
      expect(recipe.title).toBe("Tarte aux pommes de Mamie");
      const future = new Date(Date.now() + 91 * 86_400_000);
      const gc = await runCaptureGc(integrationDb, storage, { now: future });
      expect(gc.expiredCapturesPurged).toBe(1);
      const url = `/v1/recipes/${recipe.id}/provenance`;
      expect((await app.inject({ method: "GET", url })).statusCode).toBe(401);
      const sources = getRecipeProvenance.response.parse(
        (
          await app.inject({
            method: "GET",
            url,
            headers: bearer(token),
          })
        ).json(),
      );
      expect(
        sources.items.filter((item) => item.kind === "image").map((item) => item.assetId),
      ).toEqual(imageItems.map((item) => item.asset?.id));
      expect(sources.items.find((item) => item.kind === "user_text")?.textContent).toBe(
        "Pages 42-43 du cahier",
      );
      for (const suffix of ["", "?variant=thumb"]) {
        const image = await app.inject({
          method: "GET",
          url: `/v1/assets/${firstAsset?.id}${suffix}`,
          headers: bearer(token),
        });
        expect(image.statusCode).toBe(200);
        expect(image.rawPayload).toEqual(suffix === "" ? fullRes.rawPayload : thumbRes.rawPayload);
      }
    } finally {
      await app.close();
    }
  });

  it("extracts real keyframes + audio track from a synthetic MP4, runs unified multimodal extraction, and sets 7-day TTL on raw video & frames", async () => {
    const ffmpegPath = process.env.FORKCAST_FFMPEG_PATH || "ffmpeg";
    const videoPath = path.join(tmpWorkDir, "reel.mp4");
    await execFileAsync(ffmpegPath, [
      "-nostdin",
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=#d04020:s=640x360:d=2:r=24,drawbox=x=30:y=30:w=200:h=60:color=white@0.9:t=fill",
      "-f",
      "lavfi",
      "-i",
      "color=c=#188050:s=640x360:d=2:r=24,drawbox=x=350:y=220:w=220:h=70:color=black@0.9:t=fill",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=4",
      "-filter_complex",
      "[0:v][1:v]concat=n=2:v=1:a=0[v]",
      "-map",
      "[v]",
      "-map",
      "2:a",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-shortest",
      "-y",
      videoPath,
    ]);
    const mp4Bytes = await readFile(videoPath);

    const asrSpy = vi.fn();
    const fakeTranscription: TranscriptionPort = {
      enabled: true,
      async transcribe(input) {
        asrSpy(input);
        return {
          text: "On met 200 g de riz arborio et 1 oignon dans la poêle pendant 15 minutes.",
          language: "fr",
          durationSec: 4,
          segments: [{ startSec: 0, endSec: 4, text: "On met 200 g de riz arborio..." }],
        };
      },
    };

    const aiCalls: AiRecipeInput[] = [];
    const fakeAi: AiPort = {
      enabled: true,
      canEscalate: true,
      async extractOrGenerateRecipe(input) {
        aiCalls.push(input);
        return {
          title: "Risotto express en vidéo",
          language: "fr",
          description: "Extrait des images et de la voix.",
          cuisine: "Italienne",
          servings: 2,
          servingsEstimated: false,
          yieldLabel: null,
          prepMin: 5,
          cookMin: 15,
          totalMin: 20,
          timesEstimated: false,
          author: null,
          groups: [{ title: null, lines: ["200 g riz arborio", "1 oignon", "50 g parmesan"] }],
          steps: [{ sectionTitle: null, text: "Cuire 15 min en remuant.", durationSec: 900 }],
          warnings: [],
        };
      },
    };

    const config = integrationConfig();
    const storage = createLocalStorage(tmpMediaDir);
    const captureQueue = createNoopCaptureQueue();
    const imageProcessor = createImageProcessor();
    const videoProcessor = createVideoProcessor(config.media);
    const pageFetcher: PageFetchPort = {
      async fetchPage() {
        throw new Error("unused");
      },
    };

    const app = await buildIntegrationApp({
      storage,
      pageFetcher,
      imageProcessor,
      videoProcessor,
      ai: fakeAi,
      transcription: fakeTranscription,
      captureQueue,
    });
    const deps: AppDeps = {
      config,
      db: integrationDb,
      storage,
      pageFetcher,
      imageProcessor,
      videoProcessor,
      ai: fakeAi,
      transcription: fakeTranscription,
      captureQueue,
    };

    try {
      const { token } = await pairDevice(app);
      const captureId = randomUUID();
      const mp = buildMultipartPayload(
        {
          v: 1,
          inputKind: "video",
          intent: "extract",
          localeHint: "fr",
          files: [{ ordinal: 0, role: "screen_recording", filename: "reel.mp4" }],
        },
        [{ fieldName: "file0", filename: "reel.mp4", contentType: "video/mp4", data: mp4Bytes }],
      );

      const putRes = await app.inject({
        method: "PUT",
        url: `/v1/captures/${captureId}`,
        headers: { ...bearer(token), "content-type": mp.contentType },
        payload: mp.payload,
      });
      expect(putRes.statusCode, putRes.body).toBe(202);

      const beforeRun = Date.now();
      await processCaptureRun(deps, { captureId, runNo: 1 });

      // Audio track was extracted & transcribed.
      expect(asrSpy).toHaveBeenCalledTimes(1);

      // Single unified multimodal call received BOTH transcript text AND extracted keyframes!
      expect(aiCalls).toHaveLength(1);
      expect(aiCalls[0]?.mediaMode).toBe("video_frames");
      expect(aiCalls[0]?.evidenceText).toContain("200 g de riz arborio");
      expect((aiCalls[0]?.images?.length ?? 0) >= 2).toBe(true);
      expect(aiCalls[0]?.images?.[0]?.label).toMatch(/^Frame 1 \(/);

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
      expect(detail.draft?.title).toBe("Risotto express en vidéo");
      expect(detail.evidenceSummary.some((item) => item.kind === "transcript")).toBe(true);
      expect(detail.evidenceSummary.some((item) => item.kind === "frame")).toBe(true);

      // Verify 7-day TTL is set on both raw video evidence/asset and extracted frame evidence/assets.
      const dbEvidence = await integrationDb.prisma.captureEvidence.findMany({
        where: { captureId, kind: { in: ["video", "frame"] } },
        include: { asset: true },
      });
      const minExpectedTtl = beforeRun + 6 * 24 * 60 * 60 * 1000;
      const maxExpectedTtl = Date.now() + 8 * 24 * 60 * 60 * 1000;
      expect(dbEvidence.filter((e) => e.kind === "video")).toHaveLength(1);
      expect(dbEvidence.filter((e) => e.kind === "frame").length).toBeGreaterThanOrEqual(2);

      for (const row of dbEvidence) {
        expect(row.expiresAt).not.toBeNull();
        expect(row.expiresAt?.getTime() ?? 0).toBeGreaterThan(minExpectedTtl);
        expect(row.expiresAt?.getTime() ?? 0).toBeLessThan(maxExpectedTtl);
        expect(row.asset?.expiresAt).not.toBeNull();
        expect(row.asset?.expiresAt?.getTime() ?? 0).toBeGreaterThan(minExpectedTtl);
      }
      const frames = dbEvidence.filter((ev) => ev.kind === "frame");
      const missing = frames[0];
      if (!missing?.assetId) throw new Error("Missing frame");
      await integrationDb.prisma.captureEvidence.update({
        where: { id: missing.id },
        data: { assetId: null },
      });
      const retry = await app.inject({
        method: "POST",
        url: `/v1/captures/${captureId}/retry`,
        headers: bearer(token),
        payload: { expectedRunNo: 1 },
      });
      expect(retry.statusCode).toBe(202);
      expect(
        (await integrationDb.prisma.capture.findUniqueOrThrow({ where: { id: captureId } }))
          .draftJson,
      ).toBeNull();
      await processCaptureRun(deps, { captureId, runNo: 2 });
      expect(asrSpy).toHaveBeenCalledTimes(1);
      expect(aiCalls[1]?.images).toHaveLength(frames.length);
      expect(
        await integrationDb.prisma.captureEvidence.count({
          where: { captureId, kind: "frame", assetId: { not: null } },
        }),
      ).toBe(frames.length);
      const refreshed = captureDetailSchema.parse(
        (
          await app.inject({
            method: "GET",
            url: `/v1/captures/${captureId}`,
            headers: bearer(token),
          })
        ).json(),
      );
      expect(refreshed.draftVersion).toBe(2);
      const commit = await app.inject({
        method: "POST",
        url: `/v1/captures/${captureId}/commit`,
        headers: bearer(token),
        payload: { draftVersion: 2, recipe: { ...refreshed.draft, imageAssetId: missing.assetId } },
      });
      expect(commit.statusCode, commit.body).toBe(201);
      expect(
        (await integrationDb.prisma.asset.findUniqueOrThrow({ where: { id: missing.assetId } }))
          .expiresAt,
      ).toBeNull();
      const gc = await runCaptureGc(integrationDb, storage, {
        now: new Date(Date.now() + 91 * 86_400_000),
      });
      expect(gc.expiredCapturesPurged).toBe(1);
      const { recipeId } = captureCommitResponseSchema.parse(commit.json());
      const sources = await integrationDb.prisma.recipeProvenance.findMany({ where: { recipeId } });
      expect(sources.map((item) => item.kind)).toContain("transcript");
      expect(sources.some((item) => item.kind === "video" || item.kind === "frame")).toBe(false);
      expect(
        (
          await app.inject({
            method: "GET",
            url: `/v1/assets/${missing.assetId}`,
            headers: bearer(token),
          })
        ).statusCode,
      ).toBe(200);
    } finally {
      await app.close();
    }
  });

  it("uploads a manual cover via POST /v1/assets/cover, attaches it to a recipe, and proves GC preserves the cover & variants while deleting unreferenced expired assets", async () => {
    const config = integrationConfig();
    const storage = createLocalStorage(tmpMediaDir);
    const captureQueue = createNoopCaptureQueue();
    const imageProcessor = createImageProcessor();
    const videoProcessor = createVideoProcessor(config.media);
    const pageFetcher: PageFetchPort = {
      async fetchPage() {
        throw new Error("unused");
      },
    };
    const fakeAi: AiPort = {
      enabled: false,
      async extractOrGenerateRecipe() {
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
      ai: fakeAi,
      transcription,
      captureQueue,
    });

    try {
      const { token } = await pairDevice(app);
      const rawCover = await makeSyntheticExifJpeg(1600, 1200, { r: 200, g: 120, b: 60 });
      const coverMp = buildMultipartPayload(null, [
        { fieldName: "file", filename: "dish.jpg", contentType: "image/jpeg", data: rawCover },
      ]);

      const uploadRes = await app.inject({
        method: "POST",
        url: "/v1/assets/cover",
        headers: { ...bearer(token), "content-type": coverMp.contentType },
        payload: coverMp.payload,
      });
      expect(uploadRes.statusCode, uploadRes.body).toBe(201);
      const cover = coverAssetResponseSchema.parse(uploadRes.json());
      expect(cover.width).toBe(1200);
      expect(cover.height).toBe(1600);
      expect(cover.thumbhash.length).toBeGreaterThan(8);

      // Cover previewable via ?variant=card immediately during grace window before recipe save!
      const previewCard = await app.inject({
        method: "GET",
        url: `/v1/assets/${cover.id}?variant=card`,
        headers: bearer(token),
      });
      expect(previewCard.statusCode).toBe(200);
      const cardMeta = await sharp(previewCard.rawPayload).metadata();
      expect(Math.max(cardMeta.width ?? 0, cardMeta.height ?? 0)).toBe(960);

      // Attach cover to a newly created recipe.
      const createRecipeRes = await app.inject({
        method: "POST",
        url: "/v1/recipes",
        headers: bearer(token),
        payload: {
          title: "Gratin dauphinois",
          language: "fr",
          description: "Bien doré",
          cuisine: "Française",
          servings: 4,
          servingsEstimated: false,
          times: { prepMin: 15, cookMin: 45, totalMin: 60 },
          timesEstimated: false,
          groups: [
            {
              title: null,
              lines: [
                {
                  rawText: "1 kg pommes de terre",
                  nameText: "pommes de terre",
                  note: null,
                  quantityMin: 1,
                  quantityMax: null,
                  unitId: "kg",
                  qtyOrigin: "source",
                  optional: false,
                  ingredientId: null,
                  matchStatus: "unmatched",
                  matchConfidence: null,
                },
              ],
            },
          ],
          steps: [{ text: "Cuire 45 min au four.", durationSec: 2700 }],
          source: { kind: null, url: null, author: null },
          origin: "manual",
          imageAssetId: cover.id,
        },
      });
      expect(createRecipeRes.statusCode, createRecipeRes.body).toBe(201);
      const savedRecipe = recipeViewSchema.parse(createRecipeRes.json());
      expect(savedRecipe.imageAssetId).toBe(cover.id);

      // Backdate cover & its variants past the 24h grace period so we prove reachability protects them!
      const oldDate = new Date(Date.now() - 48 * 60 * 60 * 1000);
      const coverVariants = await integrationDb.prisma.assetVariant.findMany({
        where: { parentId: cover.id },
        select: { childId: true },
      });
      expect(coverVariants).toHaveLength(2);
      await integrationDb.prisma.asset.updateMany({
        where: { id: { in: [cover.id, ...coverVariants.map((v) => v.childId)] } },
        data: { createdAt: oldDate },
      });

      // Seed an unreferenced expired asset past the 24h grace period + a 100-day-old terminal capture.
      const orphanBlob = await storage.putStream(
        Readable.from([Buffer.from("stale-unreferenced-video-payload")]),
        1024 * 1024,
      );
      const orphanAsset = await integrationDb.prisma.asset.create({
        data: {
          sha256: orphanBlob.sha256,
          mimeType: "video/mp4",
          bytes: orphanBlob.bytes,
          storageKey: orphanBlob.storageKey,
          createdAt: oldDate,
          expiresAt: new Date(Date.now() - 60_000),
        },
      });

      const agedCaptureId = randomUUID();
      const hundredDaysAgo = new Date(Date.now() - 100 * 24 * 60 * 60 * 1000);
      await integrationDb.prisma.capture.create({
        data: {
          id: agedCaptureId,
          inputKind: "video",
          intent: "extract",
          status: "committed",
          committedRecipeId: savedRecipe.id,
          createdAt: hundredDaysAgo,
          updatedAt: hundredDaysAgo,
        },
      });
      await integrationDb.prisma.captureEvidence.create({
        data: {
          captureId: agedCaptureId,
          partKey: "file:0",
          ordinal: 0,
          kind: "video",
          role: "screen_recording",
          assetId: orphanAsset.id,
          expiresAt: new Date(Date.now() - 60_000),
        },
      });

      // Dry-run GC reports candidates without deleting anything.
      const dryRun = await runCaptureGc(integrationDb, storage, { dryRun: true });
      expect(dryRun.dryRun).toBe(true);
      expect(dryRun.expiredEvidenceReleased).toBe(1);
      expect(dryRun.expiredCapturesPurged).toBe(1);
      expect(dryRun.deletedAssets).toBe(1);
      expect(await storage.stat(orphanBlob.storageKey)).not.toBeNull();

      // Real GC run deletes expired capture + orphan asset from DB & disk, while keeping recipe + cover + variants!
      const gcResult = await runCaptureGc(integrationDb, storage);
      expect(gcResult.dryRun).toBe(false);
      expect(gcResult.expiredEvidenceReleased).toBe(1);
      expect(gcResult.expiredCapturesPurged).toBe(1);
      expect(gcResult.deletedAssets).toBe(1);
      expect(gcResult.reclaimedBytes).toBe(orphanBlob.bytes);
      expect(gcResult.storageErrors).toBe(0);

      // Orphan is gone from both DB and disk.
      expect(
        await integrationDb.prisma.asset.findUnique({ where: { id: orphanAsset.id } }),
      ).toBeNull();
      expect(await storage.stat(orphanBlob.storageKey)).toBeNull();

      // Aged terminal capture was purged, while the committed recipe survived untouched.
      expect(
        await integrationDb.prisma.capture.findUnique({ where: { id: agedCaptureId } }),
      ).toBeNull();
      const survivingRecipe = await integrationDb.prisma.recipe.findUnique({
        where: { id: savedRecipe.id },
      });
      expect(survivingRecipe?.imageAssetId).toBe(cover.id);

      // Cover asset AND its thumb/card variants survived GC and still stream cleanly!
      const survivingThumb = await app.inject({
        method: "GET",
        url: `/v1/assets/${cover.id}?variant=thumb`,
        headers: bearer(token),
      });
      expect(survivingThumb.statusCode).toBe(200);
      const survivingFull = await app.inject({
        method: "GET",
        url: `/v1/assets/${cover.id}`,
        headers: bearer(token),
      });
      expect(survivingFull.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });
});
