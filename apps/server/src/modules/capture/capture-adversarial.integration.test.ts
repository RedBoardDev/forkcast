import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  captureCommitResponseSchema,
  captureDetailSchema,
  captureEvidenceResponseSchema,
  captureSummarySchema,
  globalSearchResponseSchema,
  recipeViewSchema,
} from "@forkcast/core/contracts";
import sharp from "sharp";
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
import { AppError } from "../../kit/errors/app-error";
import { markCaptureDeadLetter, processCaptureRun } from "./exposed";

/** Generates an RFC 9562 UUIDv7 string matching real mobile/web client IDs. */
const generateUuidV7 = (): string => {
  const bytes = randomBytes(16);
  const now = BigInt(Date.now());
  bytes[0] = Number((now >> 40n) & 0xffn);
  bytes[1] = Number((now >> 32n) & 0xffn);
  bytes[2] = Number((now >> 24n) & 0xffn);
  bytes[3] = Number((now >> 16n) & 0xffn);
  bytes[4] = Number((now >> 8n) & 0xffn);
  bytes[5] = Number(now & 0xffn);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

interface MultipartFilePart {
  readonly fieldName: string;
  readonly filename: string;
  readonly contentType: string;
  readonly data: Buffer;
}

const buildMultipartPayload = (
  meta: Record<string, unknown> | string | null,
  files: readonly MultipartFilePart[] = [],
  options?: { readonly metaAsFile?: boolean; readonly omitMetaContentType?: boolean },
): { readonly payload: Buffer; readonly contentType: string } => {
  const boundary = `----ForkcastAdvBoundary${randomUUID().replace(/-/g, "")}`;
  const chunks: Buffer[] = [];

  if (meta !== null) {
    const rawMeta = typeof meta === "string" ? meta : JSON.stringify(meta);
    if (options?.metaAsFile) {
      chunks.push(
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="meta"; filename="meta.json"\r\nContent-Type: application/json\r\n\r\n${rawMeta}\r\n`,
        ),
      );
    } else if (options?.omitMetaContentType) {
      chunks.push(
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="meta"\r\n\r\n${rawMeta}\r\n`,
        ),
      );
    } else {
      chunks.push(
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="meta"\r\nContent-Type: application/json\r\n\r\n${rawMeta}\r\n`,
        ),
      );
    }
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

const makeSyntheticJpeg = (
  width: number,
  height: number,
  color: { readonly r: number; readonly g: number; readonly b: number },
): Promise<Buffer> =>
  sharp({ create: { width, height, channels: 3, background: color } })
    .jpeg({ quality: 85 })
    .toBuffer();

const createHarness = async (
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
      throw new Error("pageFetcher should not have been called");
    },
  };
  const ai: AiPort = overrides?.ai ?? {
    enabled: false,
    async extractOrGenerateRecipe() {
      throw new Error("AI should not have been called");
    },
  };
  const transcription: TranscriptionPort = overrides?.transcription ?? {
    enabled: false,
    async transcribe() {
      throw new Error("ASR should not have been called");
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

  return { app, deps, captureQueue, storage };
};

describe("capture adversarial integration QA", () => {
  let tmpMediaDir: string;

  beforeEach(async () => {
    tmpMediaDir = await mkdtemp(path.join(os.tmpdir(), "forkcast-adv-media-"));
  });

  afterEach(async () => {
    await rm(tmpMediaDir, { recursive: true, force: true });
  });

  it("does not fetch an Instagram URL and retries a transient blog outage before requesting input", async () => {
    const fetchPage = vi.fn(async () => {
      throw new AppError({
        code: "UNSUPPORTED_SOURCE",
        status: 422,
        message: "Temporary outage",
        details: { retryable: true },
      });
    });
    const { app, deps } = await createHarness(tmpMediaDir, { pageFetcher: { fetchPage } });
    try {
      const capture = async (url: string) => {
        const id = randomUUID();
        await integrationDb.prisma.capture.create({
          data: { id, inputKind: "url", status: "queued", sourceUrl: url },
        });
        return { captureId: id, runNo: 1 };
      };
      const ig = await capture("https://www.instagram.com/reel/ABC123/");
      await processCaptureRun(deps, ig);
      expect(fetchPage).not.toHaveBeenCalled();
      expect(
        await integrationDb.prisma.capture.findUnique({ where: { id: ig.captureId } }),
      ).toMatchObject({ status: "needs_input", reasonCode: "LOGIN_WALL" });
      const blog = await capture("https://recipes.example.test/soup");
      await expect(
        processCaptureRun(deps, blog, { retryCount: 0, retryLimit: 1, isFinalAttempt: false }),
      ).rejects.toThrow("Temporary outage");
      await processCaptureRun(deps, blog, { retryCount: 1, retryLimit: 1, isFinalAttempt: true });
      expect(fetchPage).toHaveBeenCalledTimes(2);
      expect(
        await integrationDb.prisma.capture.findUnique({ where: { id: blog.captureId } }),
      ).toMatchObject({ status: "needs_input", reasonCode: "FETCH_FAILED" });
    } finally {
      await app.close();
    }
  });

  it("ignores an in-flight page result after the dead-letter worker takes over", async () => {
    const captureId = randomUUID();
    const payload = { captureId, runNo: 1 };
    const extractOrGenerateRecipe = vi.fn(async () => {
      throw new Error("unexpected call");
    });
    const fetchPage = vi.fn(async (url: string) => {
      await markCaptureDeadLetter({ db: integrationDb }, payload);
      return {
        finalUrl: url,
        statusCode: 200,
        title: "Pancakes",
        description: null,
        canonicalUrl: url,
        author: null,
        jsonLd: [],
        mainText: "Mix 200 g flour with two eggs and 250 ml milk. Fry until golden.",
      };
    });
    const { app, deps } = await createHarness(tmpMediaDir, {
      ai: { enabled: true, extractOrGenerateRecipe },
      pageFetcher: { fetchPage },
    });
    try {
      await integrationDb.prisma.capture.create({
        data: {
          id: captureId,
          inputKind: "url",
          status: "queued",
          sourceUrl: "https://recipes.example.test/pancakes",
        },
      });
      await processCaptureRun(deps, payload);
      expect(fetchPage).toHaveBeenCalledOnce();
      expect(extractOrGenerateRecipe).not.toHaveBeenCalled();
      expect(
        await integrationDb.prisma.capture.findUnique({ where: { id: captureId } }),
      ).toMatchObject({
        status: "failed",
        draftJson: null,
        reasonCode: "EXTRACTION_FAILED",
      });
    } finally {
      await app.close();
    }
  });

  it("treats invalid provider output as terminal without a second generation", async () => {
    const extractOrGenerateRecipe = vi.fn(async () => {
      throw new AppError({
        code: "PROVIDER_UNAVAILABLE",
        status: 503,
        message: "Invalid output",
        details: { retryable: false, invalidOutput: true },
      });
    });
    const { app, deps } = await createHarness(tmpMediaDir, {
      ai: { enabled: true, extractOrGenerateRecipe },
    });
    const captureId = randomUUID();
    try {
      await integrationDb.prisma.capture.create({
        data: {
          id: captureId,
          inputKind: "prompt",
          intent: "generate",
          status: "queued",
          evidence: {
            create: {
              kind: "user_text",
              role: "primary_text",
              ordinal: 0,
              partKey: "input",
              textContent: "Generate a soup for two",
            },
          },
        },
      });
      await processCaptureRun(
        deps,
        { captureId, runNo: 1 },
        { retryCount: 0, retryLimit: 2, isFinalAttempt: false },
      );
      expect(
        await integrationDb.prisma.capture.findUnique({ where: { id: captureId } }),
      ).toMatchObject({ status: "failed", reasonCode: "EXTRACTION_FAILED" });
      expect(extractOrGenerateRecipe).toHaveBeenCalledOnce();
    } finally {
      await app.close();
    }
  });

  it("preserves long text and scrubs structured page evidence before it reaches storage", async () => {
    const { app } = await createHarness(tmpMediaDir);
    try {
      const { token } = await pairDevice(app);
      const id = randomUUID();
      const longText = `${"a".repeat(55_000)} 3 eggs`;
      const mp = buildMultipartPayload({
        v: 1,
        inputKind: "text",
        text: longText,
        page: {
          jsonLd: [
            "invalid",
            JSON.stringify({
              "@type": "Recipe",
              name: "Brioche &quot;simple&quot;",
              author: "cook@example.test",
            }),
          ],
        },
      });
      const result = await app.inject({
        method: "PUT",
        url: `/v1/captures/${id}`,
        headers: { ...bearer(token), "content-type": mp.contentType },
        payload: mp.payload,
      });
      expect(result.statusCode).toBe(202);
      const response = await app.inject({
        method: "GET",
        url: `/v1/captures/${id}/evidence`,
        headers: bearer(token),
      });
      const { items } = captureEvidenceResponseSchema.parse(response.json());
      expect(items.find((ev) => ev.kind === "user_text")?.textContent).toBe(longText);
      const blocks = items.filter((ev) => ev.kind === "jsonld");
      expect(blocks).toHaveLength(1);
      expect(JSON.parse(blocks[0]?.textContent ?? "")).toMatchObject({
        name: 'Brioche "simple"',
        author: "[redacted-email]",
      });
    } finally {
      await app.close();
    }
  });

  describe("1. Real Instagram Reel fixtures (long FR/EN captions, entities, promo walls, supersession)", () => {
    it("preserves phone-distilled Instagram Reel caption > 2,500 chars, decodes entities, verifies exact numbers, commits, and indexes into search", async () => {
      const fetchSpy = vi.fn();
      const aiInputs: AiRecipeInput[] = [];

      const fillerIntro = Array.from(
        { length: 24 },
        (_, i) =>
          `Astuce cuisine #${i + 1} : j'adore préparer cette chakchouka méditerranéenne crémeuse le dimanche midi avec des épices fraîchement moulues &amp; du pain au levain croustillant ! 🍅🔥`,
      ).join("\n");
      const tailMarker =
        "ÉTAPE FINALE APRÈS 2500 CARACTÈRES : Enfourner 25 min à 180 °C, servir brûlant avec 1½ c. à s. huile d'olive vierge extra &amp; coriandre fraîche.";
      const longInstagramCaption = [
        "🍅✨ CHAKCHOUKA ÉPICÉE AUX POIS CHICHES (FR / EN) ✨🍳",
        fillerIntro,
        "Pour 4 personnes | Préparation 15 min | Cuisson 25 min",
        "Ingrédients &amp; épices :",
        "- 2 × 400 g boîtes de tomates pelées",
        "- 1½ c. à s. huile d&#39;olive",
        "- 400 g pois chiches égouttés",
        "- 4 œufs fermiers",
        "- 1 oignon jaune émincé",
        "- ½ c. à c. cumin &amp; paprika fumé",
        "Préparation :",
        "1. Faire revenir l'oignon 5 min dans l'huile d'olive.",
        "2. Ajouter les tomates pelées, les pois chiches et les épices, laisser mijoter 15 min.",
        tailMarker,
        "#chakchouka #recettefacile #food #fyp #cuisinefrancaise #mediterraneanfood",
      ].join("\n");

      expect(longInstagramCaption.length).toBeGreaterThan(2_500);

      const { app, deps } = await createHarness(tmpMediaDir, {
        pageFetcher: {
          async fetchPage(url) {
            fetchSpy(url);
            throw new Error("Should not refetch when client supplied page evidence");
          },
        },
        ai: {
          enabled: true,
          async extractOrGenerateRecipe(input) {
            aiInputs.push(input);
            return {
              title: "Chakchouka épicée aux pois chiches",
              language: "fr",
              description: "Chakchouka méditerranéenne crémeuse et parfumée.",
              cuisine: "Méditerranéenne",
              servings: 4,
              servingsEstimated: false,
              yieldLabel: null,
              prepMin: 15,
              cookMin: 25,
              totalMin: 40,
              timesEstimated: false,
              author: "@atelier_soleil",
              groups: [
                {
                  title: null,
                  lines: [
                    "2 × 400 g boîtes de tomates pelées",
                    "1½ c. à s. huile d'olive",
                    "400 g pois chiches égouttés",
                    "4 œufs fermiers",
                    // Hallucinated from 180 °C oven temperature — verifier must downgrade to estimated!
                    "180 g beurre demi-sel",
                  ],
                },
              ],
              steps: [
                {
                  sectionTitle: null,
                  text: "Faire revenir l'oignon 5 min dans l'huile d'olive.",
                  durationSec: 300,
                },
                {
                  sectionTitle: null,
                  text: "Ajouter les tomates et pois chiches et mijoter 15 min, puis enfourner 25 min à 180 °C.",
                  durationSec: 1500,
                },
              ],
              warnings: [],
            };
          },
        },
      });

      try {
        const { token } = await pairDevice(app);
        const captureId = generateUuidV7();
        const igUrl = "https://www.instagram.com/reel/CxLongCaption99/?igsh=abc123";
        const mp = buildMultipartPayload({
          v: 1,
          inputKind: "url",
          intent: "extract",
          localeHint: "fr",
          url: igUrl,
          page: {
            title: "Chakchouka épicée &amp; crémeuse",
            description: longInstagramCaption,
            author: "@atelier_soleil",
          },
        });

        const putRes = await app.inject({
          method: "PUT",
          url: `/v1/captures/${captureId}`,
          headers: { ...bearer(token), "content-type": mp.contentType },
          payload: mp.payload,
        });
        expect(putRes.statusCode, putRes.body).toBe(202);

        // Verify stored evidence did NOT truncate at 2,000 chars and decoded HTML entities.
        const evRes = await app.inject({
          method: "GET",
          url: `/v1/captures/${captureId}/evidence`,
          headers: bearer(token),
        });
        expect(evRes.statusCode).toBe(200);
        const ev = captureEvidenceResponseSchema.parse(evRes.json());
        const pageMetaEv = ev.items.find((item) => item.kind === "page_meta");
        expect(pageMetaEv?.textContent?.length ?? 0).toBeGreaterThan(2_500);
        expect(pageMetaEv?.textContent).toContain("ÉTAPE FINALE APRÈS 2500 CARACTÈRES");
        expect(pageMetaEv?.textContent).toContain("huile d'olive");
        expect(pageMetaEv?.textContent).not.toContain("&amp;");
        expect(pageMetaEv?.textContent).not.toContain("&#39;");

        await processCaptureRun(deps, { captureId, runNo: 1 });
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(aiInputs).toHaveLength(1);
        expect(aiInputs[0]?.evidenceText.length ?? 0).toBeGreaterThan(2_500);
        expect(aiInputs[0]?.evidenceText).toContain("ÉTAPE FINALE APRÈS 2500 CARACTÈRES");
        expect(aiInputs[0]?.evidenceText).not.toContain("#fyp");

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
        const draft = detail.draft;
        expect(draft).not.toBeNull();
        if (draft === null) return;

        expect(draft.servings).toBe(4);
        expect(draft.servingsEstimated).toBe(false);
        expect(draft.times).toEqual({ prepMin: 15, cookMin: 25, totalMin: 40 });
        expect(draft.timesEstimated).toBe(false);

        const lines = draft.groups[0]?.lines ?? [];
        // 2 × 400 g boîtes de tomates pelées
        expect(lines[0]?.quantityMin).toBe(2);
        expect(lines[0]?.packSize).toBe(400);
        expect(lines[0]?.packUnitId).toBe("g");
        expect(lines[0]?.qtyOrigin).toBe("source");
        // 1½ c. à s. huile d'olive
        expect(lines[1]?.quantityMin).toBe(1.5);
        expect(lines[1]?.unitId).toBe("tbsp_metric");
        expect(lines[1]?.qtyOrigin).toBe("source");
        // 400 g pois chiches
        expect(lines[2]?.quantityMin).toBe(400);
        expect(lines[2]?.qtyOrigin).toBe("source");
        // 4 œufs
        expect(lines[3]?.quantityMin).toBe(4);
        expect(lines[3]?.qtyOrigin).toBe("source");
        // 180 g beurre hallucinated from 180 °C -> downgraded to estimated
        expect(lines[4]?.quantityMin).toBe(180);
        expect(lines[4]?.qtyOrigin).toBe("estimated");

        // Commit and verify searchable via GET /v1/search.
        const commitRes = await app.inject({
          method: "POST",
          url: `/v1/captures/${captureId}/commit`,
          headers: bearer(token),
          payload: { draftVersion: detail.draftVersion, mode: "draft", recipe: draft },
        });
        expect(commitRes.statusCode, commitRes.body).toBe(201);
        const committed = captureCommitResponseSchema.parse(commitRes.json());
        expect(committed.recipe.source.url).toBe(igUrl);
        expect(committed.recipe.source.kind).toBe("social");
        expect(committed.recipe.groups[0]?.lines[0]?.packSize).toBe(400);
        expect(committed.recipe.groups[0]?.lines[0]?.packUnitId).toBe("g");

        const searchRes = await app.inject({
          method: "GET",
          url: "/v1/search?q=Chakchouka",
          headers: bearer(token),
        });
        expect(searchRes.statusCode).toBe(200);
        const search = globalSearchResponseSchema.parse(searchRes.json());
        expect(search.recipes.some((r) => r.id === committed.recipeId)).toBe(true);
      } finally {
        await app.close();
      }
    });

    it("stops weak promo Instagram caption at needs_input (no model calls), then supersedes with multi-photo screenshots preserving original IG URL through commit", async () => {
      const aiCalls: AiRecipeInput[] = [];
      const { app, deps } = await createHarness(tmpMediaDir, {
        ai: {
          enabled: true,
          async extractOrGenerateRecipe(input) {
            aiCalls.push(input);
            return {
              title: "Cookies cœur coulant praliné",
              language: "fr",
              description: "Recette extraite des captures d'écran du Reel.",
              cuisine: "Française",
              servings: null,
              servingsEstimated: false,
              yieldLabel: "12 cookies",
              prepMin: 15,
              cookMin: 11,
              totalMin: 26,
              timesEstimated: false,
              author: "@patisserie_reel",
              groups: [
                {
                  title: null,
                  lines: ["220 g farine", "120 g beurre demi-sel", "150 g cassonade", "1 œuf"],
                },
              ],
              steps: [
                {
                  sectionTitle: null,
                  text: "Mélanger le beurre et la cassonade, ajouter l'œuf puis la farine.",
                  durationSec: null,
                },
                {
                  sectionTitle: null,
                  text: "Cuire 11 min à 180 °C.",
                  durationSec: 660,
                },
              ],
              warnings: [],
            };
          },
        },
      });

      try {
        const { token } = await pairDevice(app);
        const igUrl = "https://www.instagram.com/reel/CxPromoOnly777/?utm_source=ig_web";
        const parentId = generateUuidV7();
        const parentMp = buildMultipartPayload({
          v: 1,
          inputKind: "url",
          intent: "extract",
          localeHint: "fr",
          url: igUrl,
          page: {
            title: "Cookies praliné",
            description: "Recette en bio ! #food #fyp",
          },
        });

        const putParent = await app.inject({
          method: "PUT",
          url: `/v1/captures/${parentId}`,
          headers: { ...bearer(token), "content-type": parentMp.contentType },
          payload: parentMp.payload,
        });
        expect(putParent.statusCode, putParent.body).toBe(202);

        await processCaptureRun(deps, { captureId: parentId, runNo: 1 });

        expect(aiCalls).toHaveLength(0);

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
        expect(parentDetail.reasonCode).toBe("INSUFFICIENT_CONTENT");

        // Supersede with 2 screenshot photos -> inherits original IG URL!
        const shot1 = await makeSyntheticJpeg(1080, 1920, { r: 245, g: 240, b: 230 });
        const shot2 = await makeSyntheticJpeg(1080, 1920, { r: 230, g: 240, b: 245 });
        const childId = generateUuidV7();
        const childMp = buildMultipartPayload(
          {
            v: 1,
            inputKind: "image",
            intent: "extract",
            supersedesId: parentId,
            files: [
              { ordinal: 0, role: "screenshot", filename: "ig_shot_1.jpg" },
              { ordinal: 1, role: "screenshot", filename: "ig_shot_2.jpg" },
            ],
          },
          [
            {
              fieldName: "file0",
              filename: "ig_shot_1.jpg",
              contentType: "image/jpeg",
              data: shot1,
            },
            {
              fieldName: "file1",
              filename: "ig_shot_2.jpg",
              contentType: "image/jpeg",
              data: shot2,
            },
          ],
        );

        const putChild = await app.inject({
          method: "PUT",
          url: `/v1/captures/${childId}`,
          headers: { ...bearer(token), "content-type": childMp.contentType },
          payload: childMp.payload,
        });
        expect(putChild.statusCode, putChild.body).toBe(202);
        const childSummary = captureSummarySchema.parse(putChild.json());
        expect(childSummary.supersedesId).toBe(parentId);
        expect(childSummary.sourceUrl).toBe(igUrl);

        await processCaptureRun(deps, { captureId: childId, runNo: 1 });
        expect(aiCalls).toHaveLength(1);
        expect(aiCalls[0]?.mediaMode).toBe("photo_pages");
        expect(aiCalls[0]?.images).toHaveLength(2);
        // Query parameters are stripped before sending URLs to AI prompts (P0-11).
        expect(aiCalls[0]?.sourceUrl).toBe("https://www.instagram.com/reel/CxPromoOnly777/");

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

        const draft = childDetail.draft;
        expect(draft).not.toBeNull();
        if (draft === null) return;

        const commitRes = await app.inject({
          method: "POST",
          url: `/v1/captures/${childId}/commit`,
          headers: bearer(token),
          payload: { draftVersion: childDetail.draftVersion, mode: "draft", recipe: draft },
        });
        expect(commitRes.statusCode, commitRes.body).toBe(201);
        const committed = captureCommitResponseSchema.parse(commitRes.json());
        expect(committed.recipe.source.url).toBe(igUrl);
        expect(committed.recipe.source.kind).toBe("social");
      } finally {
        await app.close();
      }
    });
  });

  describe("2. Real messy JSON-LD recipe websites (no model calls)", () => {
    it("parses @graph with @id refs, HowToSection nested steps, PT1H15M, '45 cookies', and FR fractions/packs with no model calls and preserves everything through commit", async () => {
      const aiSpy = vi.fn();
      const messyJsonLdGraph = JSON.stringify({
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "WebSite",
            "@id": "https://biscuits.example.com/#website",
            name: "Les Biscuits de Léo",
          },
          {
            "@type": "Person",
            "@id": "https://biscuits.example.com/#author",
            name: "Léo &amp; Camille",
          },
          {
            "@type": "ImageObject",
            "@id": "https://biscuits.example.com/#hero",
            url: "https://biscuits.example.com/images/cookies.jpg",
          },
          {
            "@type": "HowToStep",
            "@id": "https://biscuits.example.com/#step-cream",
            text: "Crémer le beurre et le sucre pendant 3 min.",
          },
          {
            "@type": "Recipe",
            "@id": "https://biscuits.example.com/#recipe",
            name: "Cookies sablés &amp; pois chiches caramélisés",
            inLanguage: "fr-FR",
            author: { "@id": "https://biscuits.example.com/#author" },
            image: { "@id": "https://biscuits.example.com/#hero" },
            prepTime: "PT15M",
            cookTime: "PT1H",
            totalTime: "PT1H15M",
            recipeYield: ["45", "45 cookies"],
            recipeCuisine: "Française",
            recipeIngredient: [
              "2 × 400 g boîtes de pois chiches",
              "1½ c. à s. extrait de vanille",
              "250 g farine",
              "1 pincée de sel",
            ],
            recipeInstructions: [
              {
                "@type": "HowToSection",
                name: "Préparation de la pâte",
                itemListElement: [
                  { "@id": "https://biscuits.example.com/#step-cream" },
                  {
                    "@type": "HowToStep",
                    text: "Incorporer la farine et les pois chiches mixés.",
                  },
                ],
              },
              {
                "@type": "HowToSection",
                name: "Cuisson au four",
                itemListElement: [
                  {
                    "@type": "HowToStep",
                    text: "Cuire 12 min à 180 °C sur plaque.",
                  },
                ],
              },
            ],
          },
        ],
      });

      const { app, deps } = await createHarness(tmpMediaDir, {
        pageFetcher: {
          async fetchPage(url) {
            return {
              finalUrl: url,
              statusCode: 200,
              title: "Cookies sablés",
              description: "Recette complète",
              canonicalUrl: url,
              author: "Léo & Camille",
              jsonLd: ["{ broken-json-ld: [ ", messyJsonLdGraph],
              mainText: "Long blog story before recipe.",
            };
          },
        },
        ai: {
          enabled: true,
          async extractOrGenerateRecipe(input) {
            aiSpy(input);
            throw new Error("AI must not be called for complete JSON-LD");
          },
        },
      });

      try {
        const { token } = await pairDevice(app);
        const captureId = generateUuidV7();
        const url = "https://biscuits.example.com/cookies-sables";
        const mp = buildMultipartPayload({
          v: 1,
          inputKind: "url",
          intent: "extract",
          url,
        });

        const putRes = await app.inject({
          method: "PUT",
          url: `/v1/captures/${captureId}`,
          headers: { ...bearer(token), "content-type": mp.contentType },
          payload: mp.payload,
        });
        expect(putRes.statusCode, putRes.body).toBe(202);

        await processCaptureRun(deps, { captureId, runNo: 1 });
        expect(aiSpy).not.toHaveBeenCalled();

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
        const draft = detail.draft;
        expect(draft).not.toBeNull();
        if (draft === null) return;

        expect(draft.title).toBe("Cookies sablés & pois chiches caramélisés");
        expect(draft.source.author).toBe("Léo & Camille");
        expect(draft.servings).toBeNull();
        expect(draft.yieldLabel).toBe("45 cookies");
        expect(draft.times).toEqual({ prepMin: 15, cookMin: 60, totalMin: 75 });

        const lines = draft.groups[0]?.lines ?? [];
        expect(lines[0]?.quantityMin).toBe(2);
        expect(lines[0]?.packSize).toBe(400);
        expect(lines[0]?.packUnitId).toBe("g");
        expect(lines[1]?.quantityMin).toBe(1.5);
        expect(lines[1]?.unitId).toBe("tbsp_metric");

        expect(draft.steps).toHaveLength(3);
        expect(draft.steps[0]?.sectionTitle).toBe("Préparation de la pâte");
        expect(draft.steps[0]?.text).toBe("Crémer le beurre et le sucre pendant 3 min.");
        expect(draft.steps[1]?.sectionTitle).toBe("Préparation de la pâte");
        expect(draft.steps[2]?.sectionTitle).toBe("Cuisson au four");

        // Commit and re-fetch via GET /v1/recipes/:id to confirm Postgres round-trip!
        const commitRes = await app.inject({
          method: "POST",
          url: `/v1/captures/${captureId}/commit`,
          headers: bearer(token),
          payload: { draftVersion: detail.draftVersion, mode: "draft", recipe: draft },
        });
        expect(commitRes.statusCode, commitRes.body).toBe(201);
        const committed = captureCommitResponseSchema.parse(commitRes.json());

        const recipeRes = await app.inject({
          method: "GET",
          url: `/v1/recipes/${committed.recipeId}`,
          headers: bearer(token),
        });
        expect(recipeRes.statusCode).toBe(200);
        const recipe = recipeViewSchema.parse(recipeRes.json());
        expect(recipe.servings).toBeNull();
        expect(recipe.yieldLabel).toBe("45 cookies");
        expect(recipe.times.totalMin).toBe(75);
        expect(recipe.groups[0]?.lines[0]?.packSize).toBe(400);
        expect(recipe.groups[0]?.lines[0]?.packUnitId).toBe("g");
        expect(recipe.steps[0]?.sectionTitle).toBe("Préparation de la pâte");
        expect(recipe.steps[2]?.sectionTitle).toBe("Cuisson au four");
      } finally {
        await app.close();
      }
    });
  });

  describe("3. Concurrency, races & idempotency", () => {
    it("handles simultaneous PUT /v1/captures/:id with same UUIDv7 cleanly (one 202, one 200, 1 row, 1 job, zero 500s)", async () => {
      const { app, captureQueue } = await createHarness(tmpMediaDir);

      try {
        const { token } = await pairDevice(app);
        const captureId = generateUuidV7();
        const mp1 = buildMultipartPayload({
          v: 1,
          inputKind: "text",
          intent: "extract",
          text: "200 g farine, 3 œufs, 250 ml lait. Mélanger et cuire 10 min.",
        });
        const mp2 = buildMultipartPayload({
          v: 1,
          inputKind: "text",
          intent: "extract",
          text: "200 g farine, 3 œufs, 250 ml lait. Mélanger et cuire 10 min.",
        });

        const [resA, resB] = await Promise.all([
          app.inject({
            method: "PUT",
            url: `/v1/captures/${captureId}`,
            headers: { ...bearer(token), "content-type": mp1.contentType },
            payload: mp1.payload,
          }),
          app.inject({
            method: "PUT",
            url: `/v1/captures/${captureId}`,
            headers: { ...bearer(token), "content-type": mp2.contentType },
            payload: mp2.payload,
          }),
        ]);

        const statuses = [resA.statusCode, resB.statusCode].sort((a, b) => a - b);
        expect(statuses, `A=${resA.body} B=${resB.body}`).toEqual([200, 202]);

        const count = await integrationDb.prisma.capture.count({ where: { id: captureId } });
        expect(count).toBe(1);
        expect(captureQueue.enqueued.filter((j) => j.captureId === captureId)).toHaveLength(1);
        // Also verify simultaneous PUT with identical uploaded image file (same sha256) never 500s.
        const imgCaptureId = generateUuidV7();
        const sharedImg = await makeSyntheticJpeg(320, 240, { r: 120, g: 160, b: 200 });
        const imgMp1 = buildMultipartPayload(
          {
            v: 1,
            inputKind: "image",
            intent: "extract",
            files: [{ ordinal: 0, role: "page", filename: "p1.jpg" }],
          },
          [{ fieldName: "file0", filename: "p1.jpg", contentType: "image/jpeg", data: sharedImg }],
        );
        const imgMp2 = buildMultipartPayload(
          {
            v: 1,
            inputKind: "image",
            intent: "extract",
            files: [{ ordinal: 0, role: "page", filename: "p1.jpg" }],
          },
          [{ fieldName: "file0", filename: "p1.jpg", contentType: "image/jpeg", data: sharedImg }],
        );

        const [imgResA, imgResB] = await Promise.all([
          app.inject({
            method: "PUT",
            url: `/v1/captures/${imgCaptureId}`,
            headers: { ...bearer(token), "content-type": imgMp1.contentType },
            payload: imgMp1.payload,
          }),
          app.inject({
            method: "PUT",
            url: `/v1/captures/${imgCaptureId}`,
            headers: { ...bearer(token), "content-type": imgMp2.contentType },
            payload: imgMp2.payload,
          }),
        ]);
        const imgStatuses = [imgResA.statusCode, imgResB.statusCode].sort((a, b) => a - b);
        expect(imgStatuses, `imgA=${imgResA.body} imgB=${imgResB.body}`).toEqual([200, 202]);
        expect(await integrationDb.prisma.capture.count({ where: { id: imgCaptureId } })).toBe(1);
      } finally {
        await app.close();
      }
    });

    it("handles simultaneous POST /v1/captures/:id/commit (one 201, one 200, 1 recipe) and rejects wrong draftVersion with 409", async () => {
      const { app, deps } = await createHarness(tmpMediaDir, {
        pageFetcher: {
          async fetchPage(url) {
            return {
              finalUrl: url,
              statusCode: 200,
              title: "Gâteau yaourt",
              description: "Simple",
              canonicalUrl: url,
              author: null,
              jsonLd: [
                JSON.stringify({
                  "@context": "https://schema.org",
                  "@type": "Recipe",
                  name: "Gâteau au yaourt",
                  inLanguage: "fr",
                  recipeYield: "6 personnes",
                  recipeIngredient: ["1 yaourt", "3 œufs", "200 g farine", "150 g sucre"],
                  recipeInstructions: [{ "@type": "HowToStep", text: "Mélanger et cuire 30 min." }],
                }),
              ],
              mainText: "Gâteau au yaourt",
            };
          },
        },
      });

      try {
        const { token } = await pairDevice(app);
        const captureId = generateUuidV7();
        const mp = buildMultipartPayload({
          v: 1,
          inputKind: "url",
          intent: "extract",
          url: "https://recipes.example.com/gateau-yaourt",
        });

        expect(
          (
            await app.inject({
              method: "PUT",
              url: `/v1/captures/${captureId}`,
              headers: { ...bearer(token), "content-type": mp.contentType },
              payload: mp.payload,
            })
          ).statusCode,
        ).toBe(202);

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
        expect(detail.draftVersion).toBe(1);
        const draft = detail.draft;
        expect(draft).not.toBeNull();
        if (draft === null) return;

        // Wrong draftVersion MUST be rejected with 409 VERSION_CONFLICT.
        const wrongVerRes = await app.inject({
          method: "POST",
          url: `/v1/captures/${captureId}/commit`,
          headers: bearer(token),
          payload: { draftVersion: 99, mode: "draft", recipe: draft },
        });
        expect(wrongVerRes.statusCode).toBe(409);
        expect(wrongVerRes.json()).toMatchObject({ code: "VERSION_CONFLICT" });

        // Simultaneous valid commits -> exactly one 201, one 200, and 1 recipe row!
        const [commitA, commitB] = await Promise.all([
          app.inject({
            method: "POST",
            url: `/v1/captures/${captureId}/commit`,
            headers: bearer(token),
            payload: { draftVersion: 1, mode: "draft", recipe: draft },
          }),
          app.inject({
            method: "POST",
            url: `/v1/captures/${captureId}/commit`,
            headers: bearer(token),
            payload: { draftVersion: 1, mode: "draft", recipe: draft },
          }),
        ]);

        const statuses = [commitA.statusCode, commitB.statusCode].sort((a, b) => a - b);
        expect(statuses, `A=${commitA.body} B=${commitB.body}`).toEqual([200, 201]);

        const parsedA = captureCommitResponseSchema.parse(commitA.json());
        const parsedB = captureCommitResponseSchema.parse(commitB.json());
        expect(parsedA.recipeId).toBe(parsedB.recipeId);

        const recipeCount = await integrationDb.prisma.recipe.count({
          where: { captureId },
        });
        expect(recipeCount).toBe(1);
      } finally {
        await app.close();
      }
    });

    it("DELETE /v1/captures/:id while queued makes subsequent processCaptureRun a clean no-op with no model calls", async () => {
      const aiSpy = vi.fn();
      const { app, deps } = await createHarness(tmpMediaDir, {
        ai: {
          enabled: true,
          async extractOrGenerateRecipe(input) {
            aiSpy(input);
            throw new Error("AI must not run after discard");
          },
        },
      });

      try {
        const { token } = await pairDevice(app);
        const captureId = generateUuidV7();
        const mp = buildMultipartPayload({
          v: 1,
          inputKind: "text",
          intent: "extract",
          text: "Ingrédients : 300 g pâtes, 2 œufs, 100 g pecorino. Cuire 9 min et mélanger.",
        });

        expect(
          (
            await app.inject({
              method: "PUT",
              url: `/v1/captures/${captureId}`,
              headers: { ...bearer(token), "content-type": mp.contentType },
              payload: mp.payload,
            })
          ).statusCode,
        ).toBe(202);

        const delRes = await app.inject({
          method: "DELETE",
          url: `/v1/captures/${captureId}`,
          headers: bearer(token),
        });
        expect(delRes.statusCode).toBe(204);

        await processCaptureRun(deps, { captureId, runNo: 1 });

        expect(aiSpy).not.toHaveBeenCalled();

        const detail = captureDetailSchema.parse(
          (
            await app.inject({
              method: "GET",
              url: `/v1/captures/${captureId}`,
              headers: bearer(token),
            })
          ).json(),
        );
        expect(detail.status).toBe("discarded");
        expect(detail.draft).toBeNull();
      } finally {
        await app.close();
      }
    });

    it("rejects concurrent branching supersession (two captures superseding same parent) with one 202 and one 409", async () => {
      const { app, deps } = await createHarness(tmpMediaDir);

      try {
        const { token } = await pairDevice(app);
        const parentId = generateUuidV7();
        const parentMp = buildMultipartPayload({
          v: 1,
          inputKind: "text",
          intent: "extract",
          text: "Recette courte",
        });
        expect(
          (
            await app.inject({
              method: "PUT",
              url: `/v1/captures/${parentId}`,
              headers: { ...bearer(token), "content-type": parentMp.contentType },
              payload: parentMp.payload,
            })
          ).statusCode,
        ).toBe(202);

        // Process parent to needs_input so it is eligible for supersession (queued parents reject 409).
        await processCaptureRun(deps, { captureId: parentId, runNo: 1 });

        const childA = generateUuidV7();
        const childB = generateUuidV7();
        const mpA = buildMultipartPayload({
          v: 1,
          inputKind: "text",
          intent: "extract",
          supersedesId: parentId,
          text: "Branche A: 200 g farine, 3 œufs, 250 ml lait, cuire 10 min.",
        });
        const mpB = buildMultipartPayload({
          v: 1,
          inputKind: "text",
          intent: "extract",
          supersedesId: parentId,
          text: "Branche B: 200 g farine, 3 œufs, 250 ml lait, cuire 10 min.",
        });

        const [resA, resB] = await Promise.all([
          app.inject({
            method: "PUT",
            url: `/v1/captures/${childA}`,
            headers: { ...bearer(token), "content-type": mpA.contentType },
            payload: mpA.payload,
          }),
          app.inject({
            method: "PUT",
            url: `/v1/captures/${childB}`,
            headers: { ...bearer(token), "content-type": mpB.contentType },
            payload: mpB.payload,
          }),
        ]);

        const statuses = [resA.statusCode, resB.statusCode].sort((a, b) => a - b);
        expect(statuses, `A=${resA.body} B=${resB.body}`).toEqual([202, 409]);

        const children = await integrationDb.prisma.capture.findMany({
          where: { supersedesId: parentId },
        });
        expect(children).toHaveLength(1);
      } finally {
        await app.close();
      }
    });
  });

  describe("4. Security, limits & malformed inputs", () => {
    it("returns 401 UNAUTHENTICATED on ALL 9 capture and asset endpoints without credentials", async () => {
      const { app } = await createHarness(tmpMediaDir);
      const id = generateUuidV7();

      try {
        const mp = buildMultipartPayload({
          v: 1,
          inputKind: "text",
          intent: "extract",
          text: "Unauth test",
        });

        const requests = [
          app.inject({
            method: "PUT",
            url: `/v1/captures/${id}`,
            headers: { "content-type": mp.contentType },
            payload: mp.payload,
          }),
          app.inject({ method: "GET", url: "/v1/captures" }),
          app.inject({ method: "GET", url: `/v1/captures/${id}` }),
          app.inject({ method: "GET", url: `/v1/captures/${id}/evidence` }),
          app.inject({
            method: "POST",
            url: `/v1/captures/${id}/retry`,
            payload: { expectedRunNo: 1 },
          }),
          app.inject({ method: "DELETE", url: `/v1/captures/${id}` }),
          app.inject({
            method: "POST",
            url: `/v1/captures/${id}/commit`,
            payload: { draftVersion: 1, mode: "draft", recipe: {} },
          }),
          app.inject({ method: "GET", url: `/v1/assets/${id}` }),
          app.inject({
            method: "POST",
            url: "/v1/assets/cover",
            headers: { "content-type": mp.contentType },
            payload: mp.payload,
          }),
        ];

        const responses = await Promise.all(requests);
        expect(responses).toHaveLength(9);
        for (const res of responses) {
          expect(res.statusCode, res.body).toBe(401);
          expect(res.json()).toMatchObject({ code: "UNAUTHENTICATED" });
        }
      } finally {
        await app.close();
      }
    });

    it("rejects corrupted/truncated JPEG on POST /v1/assets/cover (422) and degrades cleanly to UNREADABLE_MEDIA on PUT /v1/captures/:id", async () => {
      const { app, deps } = await createHarness(tmpMediaDir);

      try {
        const { token } = await pairDevice(app);
        // Valid JPEG SOI header followed by truncated garbage bytes.
        const corruptedJpeg = Buffer.from([
          0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xde, 0xad, 0xbe,
          0xef,
        ]);

        // 1) POST /v1/assets/cover -> 422 UNSUPPORTED_FILE
        const coverMp = buildMultipartPayload(null, [
          {
            fieldName: "file",
            filename: "broken.jpg",
            contentType: "image/jpeg",
            data: corruptedJpeg,
          },
        ]);
        const coverRes = await app.inject({
          method: "POST",
          url: "/v1/assets/cover",
          headers: { ...bearer(token), "content-type": coverMp.contentType },
          payload: coverMp.payload,
        });
        expect(coverRes.statusCode, coverRes.body).toBe(422);
        expect(coverRes.json()).toMatchObject({ code: "UNSUPPORTED_FILE" });

        // 2) PUT /v1/captures/:id -> 202 queued -> worker marks needs_input / UNREADABLE_MEDIA
        const captureId = generateUuidV7();
        const capMp = buildMultipartPayload(
          {
            v: 1,
            inputKind: "image",
            intent: "extract",
            files: [{ ordinal: 0, role: "page", filename: "broken.jpg" }],
          },
          [
            {
              fieldName: "file0",
              filename: "broken.jpg",
              contentType: "image/jpeg",
              data: corruptedJpeg,
            },
          ],
        );
        const putRes = await app.inject({
          method: "PUT",
          url: `/v1/captures/${captureId}`,
          headers: { ...bearer(token), "content-type": capMp.contentType },
          payload: capMp.payload,
        });
        expect(putRes.statusCode, putRes.body).toBe(202);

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
        expect(detail.status).toBe("needs_input");
        expect(detail.reasonCode).toBe("UNREADABLE_MEDIA");
      } finally {
        await app.close();
      }
    });

    it("rejects spoofed non-video bytes at PUT (422) and degrades corrupted MP4 with valid ftyp header cleanly to UNREADABLE_MEDIA", async () => {
      const { app, deps } = await createHarness(tmpMediaDir);

      try {
        const { token } = await pairDevice(app);
        const beforeTmpEntries = new Set(
          (await readdir(os.tmpdir())).filter(
            (name) => name.startsWith("forkcast-vidin-") || name.startsWith("forkcast-video-"),
          ),
        );

        // 1) Plain text disguised as video/mp4 fails fast via magic-byte sniffing (422 UNSUPPORTED_FILE).
        const spoofedBytes = Buffer.from("NOT_A_REAL_MP4_STREAM_JUST_RANDOM_TEXT_BYTES_1234567890");
        const spoofedMp = buildMultipartPayload(
          {
            v: 1,
            inputKind: "video",
            intent: "extract",
            files: [{ ordinal: 0, role: "screen_recording", filename: "spoofed.mp4" }],
          },
          [
            {
              fieldName: "file0",
              filename: "spoofed.mp4",
              contentType: "video/mp4",
              data: spoofedBytes,
            },
          ],
        );
        const spoofedRes = await app.inject({
          method: "PUT",
          url: `/v1/captures/${generateUuidV7()}`,
          headers: { ...bearer(token), "content-type": spoofedMp.contentType },
          payload: spoofedMp.payload,
        });
        expect(spoofedRes.statusCode, spoofedRes.body).toBe(422);
        expect(spoofedRes.json()).toMatchObject({ code: "UNSUPPORTED_FILE" });

        // 2) Valid MP4 ftyp box header followed by truncated garbage passes intake (202) and degrades to UNREADABLE_MEDIA in worker.
        const corruptedMp4Bytes = Buffer.concat([
          Buffer.from([0x00, 0x00, 0x00, 0x18]),
          Buffer.from("ftypisom", "ascii"),
          Buffer.from([0x00, 0x00, 0x02, 0x00, 0xde, 0xad, 0xbe, 0xef, 0xca, 0xfe, 0xba, 0xbe]),
        ]);
        const captureId = generateUuidV7();
        const mp = buildMultipartPayload(
          {
            v: 1,
            inputKind: "video",
            intent: "extract",
            files: [{ ordinal: 0, role: "screen_recording", filename: "corrupt.mp4" }],
          },
          [
            {
              fieldName: "file0",
              filename: "corrupt.mp4",
              contentType: "video/mp4",
              data: corruptedMp4Bytes,
            },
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

        const detail = captureDetailSchema.parse(
          (
            await app.inject({
              method: "GET",
              url: `/v1/captures/${captureId}`,
              headers: bearer(token),
            })
          ).json(),
        );
        expect(detail.status).toBe("needs_input");
        expect(detail.reasonCode).toBe("UNREADABLE_MEDIA");

        const afterTmpEntries = (await readdir(os.tmpdir())).filter(
          (name) =>
            (name.startsWith("forkcast-vidin-") || name.startsWith("forkcast-video-")) &&
            !beforeTmpEntries.has(name),
        );
        expect(afterTmpEntries).toEqual([]);
      } finally {
        await app.close();
      }
    });

    it("rejects oversized meta (> 256 KiB) with 413 and disallowed MIME (application/x-executable) with 422", async () => {
      const { app } = await createHarness(tmpMediaDir);

      try {
        const { token } = await pairDevice(app);

        // 1) Oversized meta as file/blob part (> 256 KiB) -> 413 CAPTURE_TOO_LARGE
        const hugeMeta = {
          v: 1,
          inputKind: "text",
          intent: "extract",
          text: "A".repeat(270 * 1024),
        };
        const hugeMetaFileMp = buildMultipartPayload(hugeMeta, [], { metaAsFile: true });
        const hugeFileRes = await app.inject({
          method: "PUT",
          url: `/v1/captures/${generateUuidV7()}`,
          headers: { ...bearer(token), "content-type": hugeMetaFileMp.contentType },
          payload: hugeMetaFileMp.payload,
        });
        expect(hugeFileRes.statusCode, hugeFileRes.body).toBe(413);

        // 2) Oversized meta as standard FormData text field (> 256 KiB, matching real client formData.append) -> 413 CAPTURE_TOO_LARGE
        const hugeMetaFieldMp = buildMultipartPayload(hugeMeta, [], {
          metaAsFile: false,
          omitMetaContentType: true,
        });
        const hugeFieldRes = await app.inject({
          method: "PUT",
          url: `/v1/captures/${generateUuidV7()}`,
          headers: { ...bearer(token), "content-type": hugeMetaFieldMp.contentType },
          payload: hugeMetaFieldMp.payload,
        });
        expect(hugeFieldRes.statusCode, hugeFieldRes.body).toBe(413);
        expect(hugeFieldRes.json()).toMatchObject({ code: "CAPTURE_TOO_LARGE" });

        // 3) Disallowed MIME application/x-executable on PUT /v1/captures/:id -> 422 UNSUPPORTED_FILE
        const execMp = buildMultipartPayload(
          {
            v: 1,
            inputKind: "image",
            intent: "extract",
          },
          [
            {
              fieldName: "file0",
              filename: "payload.bin",
              contentType: "application/x-executable",
              data: Buffer.from("ELF\x7f_fake_binary"),
            },
          ],
        );
        const execCaptureRes = await app.inject({
          method: "PUT",
          url: `/v1/captures/${generateUuidV7()}`,
          headers: { ...bearer(token), "content-type": execMp.contentType },
          payload: execMp.payload,
        });
        expect(execCaptureRes.statusCode, execCaptureRes.body).toBe(422);
        expect(execCaptureRes.json()).toMatchObject({ code: "UNSUPPORTED_FILE" });

        // 4) Disallowed MIME on POST /v1/assets/cover -> 422 UNSUPPORTED_FILE
        const execCoverMp = buildMultipartPayload(null, [
          {
            fieldName: "file",
            filename: "payload.bin",
            contentType: "application/x-executable",
            data: Buffer.from("ELF\x7f_fake_binary"),
          },
        ]);
        const execCoverRes = await app.inject({
          method: "POST",
          url: "/v1/assets/cover",
          headers: { ...bearer(token), "content-type": execCoverMp.contentType },
          payload: execCoverMp.payload,
        });
        expect(execCoverRes.statusCode, execCoverRes.body).toBe(422);
        expect(execCoverRes.json()).toMatchObject({ code: "UNSUPPORTED_FILE" });
      } finally {
        await app.close();
      }
    });

    it("returns 404 on GET /v1/assets/:id for unknown UUID, expired asset, and discarded capture asset", async () => {
      const { app } = await createHarness(tmpMediaDir);

      try {
        const { token } = await pairDevice(app);

        // 1) Unknown asset UUID -> 404
        const unknownRes = await app.inject({
          method: "GET",
          url: `/v1/assets/${generateUuidV7()}`,
          headers: bearer(token),
        });
        expect(unknownRes.statusCode).toBe(404);
        expect(unknownRes.json()).toMatchObject({ code: "NOT_FOUND" });

        // 2) Upload a valid capture image, then expire it -> 404
        const validJpeg = await makeSyntheticJpeg(400, 300, { r: 100, g: 150, b: 200 });
        const captureId = generateUuidV7();
        const mp = buildMultipartPayload(
          {
            v: 1,
            inputKind: "image",
            intent: "extract",
            files: [{ ordinal: 0, role: "page", filename: "photo.jpg" }],
          },
          [
            {
              fieldName: "file0",
              filename: "photo.jpg",
              contentType: "image/jpeg",
              data: validJpeg,
            },
          ],
        );
        expect(
          (
            await app.inject({
              method: "PUT",
              url: `/v1/captures/${captureId}`,
              headers: { ...bearer(token), "content-type": mp.contentType },
              payload: mp.payload,
            })
          ).statusCode,
        ).toBe(202);

        const ev = captureEvidenceResponseSchema.parse(
          (
            await app.inject({
              method: "GET",
              url: `/v1/captures/${captureId}/evidence`,
              headers: bearer(token),
            })
          ).json(),
        );
        const assetId = ev.items.find((i) => i.kind === "image")?.asset?.id;
        expect(assetId).toBeTruthy();
        if (!assetId) return;

        // Accessible while active
        expect(
          (
            await app.inject({
              method: "GET",
              url: `/v1/assets/${assetId}`,
              headers: bearer(token),
            })
          ).statusCode,
        ).toBe(200);

        // Expire asset -> 404
        await integrationDb.prisma.asset.update({
          where: { id: assetId },
          data: { expiresAt: new Date(Date.now() - 10_000) },
        });
        const expiredRes = await app.inject({
          method: "GET",
          url: `/v1/assets/${assetId}`,
          headers: bearer(token),
        });
        expect(expiredRes.statusCode).toBe(404);

        // Un-expire asset, then discard capture -> still 404!
        await integrationDb.prisma.asset.update({
          where: { id: assetId },
          data: { expiresAt: null },
        });
        expect(
          (
            await app.inject({
              method: "DELETE",
              url: `/v1/captures/${captureId}`,
              headers: bearer(token),
            })
          ).statusCode,
        ).toBe(204);

        const discardedRes = await app.inject({
          method: "GET",
          url: `/v1/assets/${assetId}`,
          headers: bearer(token),
        });
        expect(discardedRes.statusCode).toBe(404);
      } finally {
        await app.close();
      }
    });
  });
});
