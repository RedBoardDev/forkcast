import { extractSchemaOrgRecipe } from "@forkcast/core/capture";
import { type CaptureSummary, captureMetaSchema } from "@forkcast/core/contracts";
import type { ShareIntent } from "expo-share-intent";
import { type ApiClient, createApiError } from "../../lib/api/client";
import {
  BACKOFF_MAX_MS,
  BACKOFF_MIN_MS,
  computeBackoffMs,
  createMemoryOutboxBackend,
  createOutboxEngine,
  type OutboxFileStager,
} from "./outbox-logic";
import { distillUrlOnDevice } from "./page-distill";
import { decodeHtmlEntities, distillHtmlToPageMeta } from "./page-distill-pure";
import { extractHttpUrl, parseSafariJsonLd, parseSharePayload } from "./share-parser";

const makeSummary = (
  id: string,
  inputKind: CaptureSummary["inputKind"] = "url",
): CaptureSummary => ({
  id,
  inputKind,
  intent: "extract",
  status: "queued",
  runNo: 1,
  sourceKind: null,
  sourceUrl: null,
  titleHint: null,
  reasonCode: null,
  errorMessage: null,
  draftVersion: 0,
  committedRecipeId: null,
  supersedesId: null,
  createdAt: "2026-12-21T00:00:00.000Z",
  updatedAt: "2026-12-21T00:00:00.000Z",
});

const stubApi = (uploadCapture: ApiClient["uploadCapture"]): ApiClient => ({
  baseUrl: "https://cook.test",
  call: jest.fn(),
  uploadCapture,
  uploadCover: jest.fn(),
  assetImageSource: jest.fn(),
});

describe("share-parser adversarial cases", () => {
  it("parses Instagram Reel share intents with ?igsh query without duplicating URL into note", () => {
    const reelUrl = "https://www.instagram.com/reel/FixtureAb12/?igsh=exampleShareId==";
    const intent: ShareIntent = {
      type: "weburl",
      webUrl: reelUrl,
      text: reelUrl,
      files: null,
    };

    const parsed = parseSharePayload(intent);
    expect(parsed).not.toBeNull();
    if (parsed === null) return;

    const validated = captureMetaSchema.parse(parsed.meta);
    expect(validated.inputKind).toBe("url");
    expect(validated.url).toBe(reelUrl);
    expect(validated.note).toBeUndefined();
    expect(parsed.files).toEqual([]);
  });

  it("extracts an Instagram Reel URL embedded inside free-form text and preserves the caption as note", () => {
    const intent: ShareIntent = {
      type: "text",
      webUrl: null,
      text: "Recette trop bonne à tester https://www.instagram.com/reel/D1a2B3c4/?igsh=abc123 ce weekend",
      files: null,
    };

    const parsed = parseSharePayload(intent);
    expect(parsed).not.toBeNull();
    if (parsed === null) return;

    const validated = captureMetaSchema.parse(parsed.meta);
    expect(validated.inputKind).toBe("url");
    expect(validated.url).toBe("https://www.instagram.com/reel/D1a2B3c4/?igsh=abc123");
    expect(validated.note).toContain("Recette trop bonne");
  });

  it("parses Safari __jsonld as both JSON array string and legacy newline-joined JSON-LD blocks", () => {
    const breadcrumb = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
    });
    const recipe = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Recipe",
      name: "Quiche lorraine",
      recipeIngredient: ["200 g lardons", "3 œufs", "20 cl crème fraîche"],
      recipeInstructions: [{ "@type": "HowToStep", text: "Cuire 35 min à 180 °C." }],
    });

    // Modern JSON array string emitted by preprocessorInjectJS
    const modernBlocks = parseSafariJsonLd(JSON.stringify([breadcrumb, recipe]));
    expect(modernBlocks).toEqual([breadcrumb, recipe]);
    expect(extractSchemaOrgRecipe(modernBlocks)?.draft.title).toBe("Quiche lorraine");

    // Legacy newline-joined JSON-LD string
    const legacyBlocks = parseSafariJsonLd(`${breadcrumb}\n${recipe}`);
    expect(legacyBlocks).toEqual([breadcrumb, recipe]);
    expect(extractSchemaOrgRecipe(legacyBlocks)?.draft.title).toBe("Quiche lorraine");
  });

  it("preserves exact ordering for 10 shared photos and infers missing MIME types from filename", () => {
    const files = Array.from({ length: 10 }, (_, idx) => ({
      fileName: `book-page-${String(idx + 1).padStart(2, "0")}.${idx === 9 ? "heic" : "jpg"}`,
      mimeType: idx === 9 ? "application/octet-stream" : "image/jpeg",
      path: `/var/mobile/Containers/Data/group/page-${idx + 1}.${idx === 9 ? "heic" : "jpg"}`,
      size: 100_000 + idx,
      width: 1200,
      height: 1600,
      duration: null,
    }));

    const parsed = parseSharePayload({
      type: "media",
      webUrl: null,
      text: null,
      files,
    });

    expect(parsed).not.toBeNull();
    if (parsed === null) return;

    const validated = captureMetaSchema.parse(parsed.meta);
    expect(validated.inputKind).toBe("image");
    expect(parsed.files).toHaveLength(10);
    expect(parsed.files.map((f) => f.filename)).toEqual(files.map((f) => f.fileName));
    expect(parsed.files[9]?.mimeType).toBe("image/heic");
    expect(validated.files?.map((f) => f.ordinal)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it("classifies shared videos as inputKind video", () => {
    const parsed = parseSharePayload({
      type: "media",
      webUrl: null,
      text: "Recette filmée",
      files: [
        {
          fileName: "reel.mov",
          mimeType: "video/quicktime",
          path: "file:///tmp/reel.mov",
          size: 5_000_000,
          width: 1080,
          height: 1920,
          duration: 32_000,
        },
      ],
    });

    expect(parsed).not.toBeNull();
    if (parsed === null) return;
    const validated = captureMetaSchema.parse(parsed.meta);
    expect(validated.inputKind).toBe("video");
    expect(validated.note).toBe("Recette filmée");
    expect(parsed.files[0]).toMatchObject({
      mimeType: "video/quicktime",
      role: "video",
    });
  });

  it("returns null for empty shares and rejects non-http URL schemes", () => {
    expect(parseSharePayload({ type: null, webUrl: null, text: null, files: null })).toBeNull();
    expect(parseSharePayload({ type: "text", webUrl: "", text: "   \n\t ", files: [] })).toBeNull();
    expect(extractHttpUrl("javascript:alert(1)")).toBeNull();
    expect(extractHttpUrl("file:///etc/passwd")).toBeNull();
  });
});

describe("page-distill adversarial HTML & fetch cases", () => {
  it("handles single-quoted meta attributes and reversed attribute order (content before property/name)", () => {
    const html = `<!doctype html>
<html>
  <head>
    <meta content='Gâteau au yaourt "classique"' property='og:title' />
    <meta content="1 pot de yaourt, 3 pots de farine, 2 pots de sucre" property="og:description" />
    <meta content="Chef Camille" name="author" />
    <link href="/recettes/gateau-yaourt" rel='canonical alternate' />
  </head>
</html>`;

    const meta = distillHtmlToPageMeta(html, "https://cuisine.example.com/p/123?utm=1");
    expect(meta).toEqual({
      title: 'Gâteau au yaourt "classique"',
      description: "1 pot de yaourt, 3 pots de farine, 2 pots de sucre",
      author: "Chef Camille",
      canonicalUrl: "https://cuisine.example.com/recettes/gateau-yaourt",
    });
  });

  it("preserves Instagram captions containing -> / => arrows inside quoted meta attributes and ignores data-* prefixes", () => {
    const html = `<html><head>
      <meta data-property="wrong" property="og:title" content="Pâtes citron -> prêt en 15 min" />
      <meta content="Étape 1 -> cuire les pâtes\nÉtape 2 => ajouter citron &amp; parmesan" property="og:description" />
    </head></html>`;

    const meta = distillHtmlToPageMeta(html, "https://www.instagram.com/reel/ARROW1/");
    expect(meta?.title).toBe("Pâtes citron -> prêt en 15 min");
    expect(meta?.description).toBe(
      "Étape 1 -> cuire les pâtes\nÉtape 2 => ajouter citron & parmesan",
    );
  });

  it("tolerates malformed and out-of-range HTML entities without throwing", () => {
    const input =
      "A &amp; B &#x110000; &#99999999; &#0; &unknown; &amp unclosed &#x27;ok&#x27; &#xe9;";
    expect(decodeHtmlEntities(input)).toBe(
      "A & B &#x110000; &#99999999; &#0; &unknown; &amp unclosed 'ok' é",
    );
  });

  it("extracts multiple JSON-LD script blocks including charset params and single quotes", () => {
    const html = `<html><head>
      <title>Velouté de potimarron</title>
      <script type="application/ld+json">{"@type":"WebSite","name":"Blog"}</script>
      <script type='application/ld+json; charset=utf-8'>{"@type":"Recipe","name":"Velouté"}</script>
      <script type="text/javascript">window.__x = 1;</script>
      <script type="application/ld+json">   </script>
    </head></html>`;

    const meta = distillHtmlToPageMeta(html, "https://blog.example.com/veloute");
    expect(meta?.jsonLd).toEqual([
      '{"@type":"WebSite","name":"Blog"}',
      '{"@type":"Recipe","name":"Velouté"}',
    ]);
  });

  it("caps fetched HTML at 1.5 MB so head metadata still extracts and trailing payload past the cap is dropped", async () => {
    const padding = "x".repeat(1_600_000);
    const hugeHtml = `<html><head><meta property="og:title" content="Soupe géante" /></head><body>${padding}<script type="application/ld+json">{"@type":"Recipe","name":"PastCap"}</script></body></html>`;

    const mockFetch = (async () =>
      new Response(hugeHtml, {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      })) as typeof fetch;

    const meta = await distillUrlOnDevice("https://example.com/huge", mockFetch);
    expect(meta?.title).toBe("Soupe géante");
    expect(meta?.jsonLd).toBeUndefined();
  });

  it("returns null for non-HTML application/pdf content-type, 404/429 responses, and non-http schemes", async () => {
    const pdfFetch = (async () =>
      new Response("%PDF-1.7", {
        status: 200,
        headers: { "content-type": "application/pdf" },
      })) as typeof fetch;
    expect(await distillUrlOnDevice("https://example.com/recipe.pdf", pdfFetch)).toBeNull();

    for (const status of [404, 429]) {
      const errFetch = (async () =>
        new Response("<html><title>Blocked</title></html>", {
          status,
          headers: { "content-type": "text/html" },
        })) as typeof fetch;
      expect(await distillUrlOnDevice("https://example.com/blocked", errFetch)).toBeNull();
    }

    let fetchCalled = false;
    const spyFetch: typeof fetch = async () => {
      fetchCalled = true;
      throw new Error("should not fetch non-http schemes");
    };
    expect(await distillUrlOnDevice("file:///etc/passwd", spyFetch)).toBeNull();
    expect(fetchCalled).toBe(false);
  });
});

describe("outbox-logic adversarial cases", () => {
  it("enforces duplicate handoffId idempotency without restaging files", async () => {
    const backend = createMemoryOutboxBackend();
    const stageCalls: string[] = [];
    const stager: OutboxFileStager = {
      stageFiles: async (captureId, files) => {
        stageCalls.push(captureId);
        return files.map((file, ordinal) => ({
          ordinal,
          role: file.role ?? "image",
          localUri: `file:///staged/${captureId}/${file.filename}`,
          mimeType: file.mimeType,
          filename: file.filename,
        }));
      },
      cleanupCaptureFiles: async () => undefined,
    };

    const engine = createOutboxEngine(backend, stager, { now: () => 1_000 });
    const payload = {
      handoffId: "share-abcdef0123456789",
      instanceId: "inst-1",
      meta: { v: 1 as const, inputKind: "image" as const },
      files: [{ uri: "file:///tmp/1.jpg", mimeType: "image/jpeg", filename: "1.jpg" }],
    };

    const first = await engine.enqueue(payload);
    const second = await engine.enqueue(payload);
    const third = await engine.enqueue(payload);

    expect(second.id).toBe(first.id);
    expect(third.id).toBe(first.id);
    expect(stageCalls).toHaveLength(1);
    expect(await engine.listPending("inst-1")).toHaveLength(1);
  });

  it("applies 5xx exponential backoff capped at 15 min without deleting staged files", async () => {
    let clock = 100_000;
    const cleaned: string[] = [];
    const backend = createMemoryOutboxBackend();
    const stager: OutboxFileStager = {
      stageFiles: async (captureId, files) =>
        files.map((f, ordinal) => ({
          ordinal,
          role: f.role ?? "image",
          localUri: `file:///staged/${captureId}/${f.filename}`,
          mimeType: f.mimeType,
          filename: f.filename,
        })),
      cleanupCaptureFiles: async (id) => {
        cleaned.push(id);
      },
    };

    const engine = createOutboxEngine(backend, stager, {
      now: () => clock,
      random: () => 0.5, // exact base (jitter = 1.0)
    });
    const entry = await engine.enqueue({
      instanceId: "inst-1",
      meta: { v: 1, inputKind: "url", url: "https://example.com/r" },
      files: [{ uri: "file:///tmp/a.jpg", mimeType: "image/jpeg", filename: "a.jpg" }],
    });

    const api503 = stubApi(async () => {
      throw createApiError("Service unavailable", {
        code: "UNKNOWN",
        status: 503,
        requestId: "req-503",
        details: undefined,
      });
    });

    const expectedDelays = [
      BACKOFF_MIN_MS, // attempt 1: 5s
      10_000, // attempt 2: 10s
      20_000, // attempt 3: 20s
      40_000, // attempt 4: 40s
      80_000, // attempt 5: 80s
      160_000, // attempt 6: 160s
      320_000, // attempt 7: 320s
      640_000, // attempt 8: 640s
      BACKOFF_MAX_MS, // attempt 9: capped at 15m (900_000ms)
      BACKOFF_MAX_MS, // attempt 10: stays capped at 15m
    ];

    for (let i = 0; i < expectedDelays.length; i += 1) {
      const res = await engine.drain(api503, "inst-1");
      expect(res.failedIds).toEqual([entry.id]);
      const row = await backend.getById(entry.id);
      expect(row?.status).toBe("retrying");
      expect(row?.attempts).toBe(i + 1);
      expect(row?.nextAttemptAt).toBe(clock + (expectedDelays[i] ?? BACKOFF_MAX_MS));
      expect(cleaned).toEqual([]);
      clock = row?.nextAttemptAt ?? clock;
    }

    expect(computeBackoffMs(50, () => 1)).toBe(BACKOFF_MAX_MS);
  });

  it("immediately marks 400, 413, and 422 errors as dead without deleting files", async () => {
    for (const status of [400, 413, 422]) {
      const cleaned: string[] = [];
      const backend = createMemoryOutboxBackend();
      const stager: OutboxFileStager = {
        stageFiles: async (id, files) =>
          files.map((f, ordinal) => ({
            ordinal,
            role: f.role ?? "file",
            localUri: `file:///staged/${id}/${f.filename}`,
            mimeType: f.mimeType,
            filename: f.filename,
          })),
        cleanupCaptureFiles: async (id) => {
          cleaned.push(id);
        },
      };

      const engine = createOutboxEngine(backend, stager, { now: () => 1_000 });
      const entry = await engine.enqueue({
        instanceId: "inst-1",
        meta: { v: 1, inputKind: "text", text: "bad" },
        files: [
          { uri: "file:///tmp/x.bin", mimeType: "application/octet-stream", filename: "x.bin" },
        ],
      });

      const rejectApi = stubApi(async () => {
        throw createApiError(`HTTP ${status}`, {
          code:
            status === 413
              ? "CAPTURE_TOO_LARGE"
              : status === 422
                ? "UNSUPPORTED_FILE"
                : "VALIDATION",
          status,
          requestId: `req-${status}`,
          details: undefined,
        });
      });

      const res = await engine.drain(rejectApi, "inst-1");
      expect(res.failedIds).toEqual([entry.id]);
      const row = await backend.getById(entry.id);
      expect(row?.status).toBe("dead");
      expect(row?.attempts).toBe(1);
      expect(cleaned).toEqual([]);
    }
  });

  it("keeps 401 and 403 entries paused for retry without marking dead or deleting staged files", async () => {
    for (const status of [401, 403]) {
      const cleaned: string[] = [];
      const backend = createMemoryOutboxBackend();
      const stager: OutboxFileStager = {
        stageFiles: async (id, files) =>
          files.map((f, ordinal) => ({
            ordinal,
            role: f.role ?? "image",
            localUri: `file:///staged/${id}/${f.filename}`,
            mimeType: f.mimeType,
            filename: f.filename,
          })),
        cleanupCaptureFiles: async (id) => {
          cleaned.push(id);
        },
      };

      const engine = createOutboxEngine(backend, stager, { now: () => 5_000, random: () => 0.5 });
      const entry = await engine.enqueue({
        instanceId: "inst-1",
        meta: { v: 1, inputKind: "image" },
        files: [{ uri: "file:///tmp/p.jpg", mimeType: "image/jpeg", filename: "p.jpg" }],
      });

      const expectedCode = status === 401 ? "UNAUTHENTICATED" : "FORBIDDEN";
      const authFailApi = stubApi(async () => {
        throw createApiError("Unauthorized", {
          code: expectedCode,
          status,
          requestId: `req-${status}`,
          details: undefined,
        });
      });

      const res = await engine.drain(authFailApi, "inst-1");
      expect(res.sentIds).toEqual([]);
      expect(res.failedIds).toEqual([entry.id]);

      const row = await backend.getById(entry.id);
      expect(row?.status).toBe("retrying");
      expect(row?.lastErrorCode).toBe(expectedCode);
      expect(cleaned).toEqual([]);
      expect(await engine.listPending("inst-1")).toHaveLength(1);
    }
  });

  it("cleans up staged files ONLY after a successful 200/202 server receipt", async () => {
    for (const _receiptCase of ["200-idempotent", "202-accepted"] as const) {
      const cleaned: string[] = [];
      const backend = createMemoryOutboxBackend();
      const stager: OutboxFileStager = {
        stageFiles: async (id, files) =>
          files.map((f, ordinal) => ({
            ordinal,
            role: f.role ?? "image",
            localUri: `file:///staged/${id}/${f.filename}`,
            mimeType: f.mimeType,
            filename: f.filename,
          })),
        cleanupCaptureFiles: async (id) => {
          cleaned.push(id);
        },
      };

      const engine = createOutboxEngine(backend, stager, { now: () => 10_000 });
      const entry = await engine.enqueue({
        instanceId: "inst-1",
        meta: { v: 1, inputKind: "image" },
        files: [{ uri: "file:///tmp/photo.jpg", mimeType: "image/jpeg", filename: "photo.jpg" }],
      });

      const okApi = stubApi(async (id) => {
        // Staged files must still exist while uploadCapture is in flight
        expect(cleaned).toEqual([]);
        return makeSummary(id, "image");
      });

      const res = await engine.drain(okApi, "inst-1");
      expect(res.sentIds).toEqual([entry.id]);
      expect(cleaned).toEqual([entry.id]);
      expect((await backend.getById(entry.id))?.status).toBe("sent");
      expect(await engine.listPending("inst-1")).toEqual([]);
    }
  });
});
