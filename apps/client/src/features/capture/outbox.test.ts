import type { CaptureSummary } from "@forkcast/core/contracts";
import { type ApiClient, createApiError } from "../../lib/api/client";
import {
  BACKOFF_MAX_MS,
  BACKOFF_MIN_MS,
  computeBackoffMs,
  createMemoryOutboxBackend,
  createOutboxEngine,
  type OutboxFileStager,
} from "./outbox-logic";
import { generateUuidV7 } from "./uuidv7";

const makeSummary = (id: string): CaptureSummary => ({
  id,
  inputKind: "audio",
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

describe("generateUuidV7", () => {
  it("produces RFC 9562 UUIDv7 strings with version 7, variant 10, and chronological prefix", () => {
    const first = generateUuidV7(1_700_000_000_000);
    const second = generateUuidV7(1_700_000_005_000);

    const uuidv7Re = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    expect(first).toMatch(uuidv7Re);
    expect(second).toMatch(uuidv7Re);
    expect(first.slice(0, 13) < second.slice(0, 13)).toBe(true);
  });
});

describe("computeBackoffMs", () => {
  it("scales exponentially from 5s up to 15m with jitter", () => {
    // random() = 0.5 => jitter factor 1.0 (exact base)
    expect(computeBackoffMs(1, () => 0.5)).toBe(BACKOFF_MIN_MS);
    expect(computeBackoffMs(2, () => 0.5)).toBe(10_000);
    expect(computeBackoffMs(3, () => 0.5)).toBe(20_000);
    expect(computeBackoffMs(10, () => 0.5)).toBe(BACKOFF_MAX_MS);

    // Lower & upper jitter bounds remain clamped to [5s, 15m]
    expect(computeBackoffMs(1, () => 0)).toBe(BACKOFF_MIN_MS);
    expect(computeBackoffMs(20, () => 1)).toBe(BACKOFF_MAX_MS);
  });
});

describe("createOutboxEngine", () => {
  it("deduplicates repeated share dispatches via handoffId", async () => {
    const backend = createMemoryOutboxBackend();
    const staged: string[] = [];
    const stager: OutboxFileStager = {
      stageFiles: async (captureId, files) => {
        staged.push(captureId);
        return files.map((file, ordinal) => ({
          ordinal,
          role: file.role ?? "file",
          localUri: `file:///durable/${captureId}/${file.filename}`,
          mimeType: file.mimeType,
          filename: file.filename,
        }));
      },
      cleanupCaptureFiles: async () => undefined,
    };

    const engine = createOutboxEngine(backend, stager, { now: () => 1_000 });
    const first = await engine.enqueue({
      handoffId: "share-instagram-123",
      instanceId: "inst-1",
      meta: { v: 1, inputKind: "url", url: "https://instagram.com/reel/abc" },
    });
    const duplicate = await engine.enqueue({
      handoffId: "share-instagram-123",
      instanceId: "inst-1",
      meta: { v: 1, inputKind: "url", url: "https://instagram.com/reel/abc" },
    });

    expect(duplicate.id).toBe(first.id);
    expect(staged).toHaveLength(1);
    expect(await engine.listPending("inst-1")).toHaveLength(1);
  });

  it("retries on transient errors without deleting local files, then cleans up after 202 receipt", async () => {
    let clock = 10_000;
    const cleanedUp: string[] = [];
    const backend = createMemoryOutboxBackend();
    const stager: OutboxFileStager = {
      stageFiles: async (captureId, files) =>
        files.map((file, ordinal) => ({
          ordinal,
          role: file.role ?? "audio",
          localUri: `file:///durable/${captureId}/${file.filename}`,
          mimeType: file.mimeType,
          filename: file.filename,
        })),
      cleanupCaptureFiles: async (captureId) => {
        cleanedUp.push(captureId);
      },
    };

    const engine = createOutboxEngine(backend, stager, {
      now: () => clock,
      random: () => 0.5,
    });

    const entry = await engine.enqueue({
      instanceId: "inst-1",
      meta: { v: 1, inputKind: "audio" },
      files: [
        { uri: "file:///tmp/rec.m4a", mimeType: "audio/mp4", filename: "rec.m4a", role: "audio" },
      ],
    });

    const failingApi = stubApi(async () => {
      throw createApiError("Offline", {
        code: "NETWORK",
        status: 0,
        requestId: null,
        details: undefined,
      });
    });

    const firstPass = await engine.drain(failingApi, "inst-1");
    expect(firstPass.sentIds).toEqual([]);
    expect(firstPass.failedIds).toEqual([entry.id]);
    expect(cleanedUp).toEqual([]);

    const afterFail = await backend.getById(entry.id);
    expect(afterFail?.status).toBe("retrying");
    expect(afterFail?.attempts).toBe(1);
    expect(afterFail?.nextAttemptAt).toBe(10_000 + BACKOFF_MIN_MS);

    // Before backoff elapses, drain skips the retrying item.
    const uploadMock = jest.fn(async (id: string) => makeSummary(id));
    const okApi = stubApi(uploadMock);
    const earlyPass = await engine.drain(okApi, "inst-1");
    expect(earlyPass.sentIds).toEqual([]);
    expect(uploadMock).not.toHaveBeenCalled();

    // Once backoff elapses, drain uploads and cleans up local file ONLY after valid receipt.
    clock += BACKOFF_MIN_MS;
    const secondPass = await engine.drain(okApi, "inst-1");
    expect(secondPass.sentIds).toEqual([entry.id]);
    expect(cleanedUp).toEqual([entry.id]);
    expect(await engine.listPending("inst-1")).toEqual([]);
  });

  it("marks terminal 400/413/422 errors as dead and allows manual retry or deletion", async () => {
    const cleanedUp: string[] = [];
    const backend = createMemoryOutboxBackend();
    const stager: OutboxFileStager = {
      stageFiles: async () => [],
      cleanupCaptureFiles: async (captureId) => {
        cleanedUp.push(captureId);
      },
    };
    const engine = createOutboxEngine(backend, stager, { now: () => 50_000 });

    const entry = await engine.enqueue({
      instanceId: "inst-1",
      meta: { v: 1, inputKind: "text", text: "Test" },
    });

    const rejectApi = stubApi(async () => {
      throw createApiError("Unsupported file", {
        code: "UNSUPPORTED_FILE",
        status: 422,
        requestId: "req-1",
        details: undefined,
      });
    });

    await engine.drain(rejectApi, "inst-1");
    const dead = await backend.getById(entry.id);
    expect(dead?.status).toBe("dead");
    expect(dead?.lastErrorCode).toBe("UNSUPPORTED_FILE");
    expect(cleanedUp).toEqual([]);

    await engine.retry(entry.id);
    const reStaged = await backend.getById(entry.id);
    expect(reStaged?.status).toBe("staged");

    await engine.remove(entry.id);
    expect(await backend.getById(entry.id)).toBeNull();
    expect(cleanedUp).toEqual([entry.id]);
  });

  it("purges private payload on receipt and allows re-sharing identical content later (P0-07)", async () => {
    const backend = createMemoryOutboxBackend();
    const stager: OutboxFileStager = {
      stageFiles: async (id, files) =>
        files.map((file, ordinal) => ({
          ordinal,
          role: file.role ?? "image",
          localUri: `forkcast-outbox/${id}/${file.filename}`,
          mimeType: file.mimeType,
          filename: file.filename,
        })),
      cleanupCaptureFiles: async () => undefined,
    };

    const engine = createOutboxEngine(backend, stager, { now: () => 20_000 });
    const first = await engine.enqueue({
      handoffId: "share-same-content",
      instanceId: "inst-A",
      meta: {
        v: 1,
        inputKind: "url",
        url: "https://instagram.com/reel/secret-token?igsh=abc",
        note: "Private note",
      },
    });

    const okApi = stubApi(async (id) => makeSummary(id));
    await engine.drain(okApi, "inst-A");

    // Sent row must purge private URL, note, files, and handoffId immediately.
    const sentRow = await backend.getById(first.id);
    expect(sentRow?.status).toBe("sent");
    expect(sentRow?.handoffId).toBeNull();
    expect(sentRow?.meta.url).toBeUndefined();
    expect(sentRow?.meta.note).toBeUndefined();
    expect(sentRow?.files).toEqual([]);

    // Re-sharing the exact same handoffId later (or on another server) creates a NEW pending entry.
    const second = await engine.enqueue({
      handoffId: "share-same-content",
      instanceId: "inst-B",
      meta: {
        v: 1,
        inputKind: "url",
        url: "https://instagram.com/reel/secret-token?igsh=abc",
      },
    });

    expect(second.id).not.toBe(first.id);
    expect(second.status).toBe("staged");
    expect(await engine.listPending("inst-B")).toHaveLength(1);
  });

  it("serializes concurrent drains, skips items deleted mid-drain, and stops immediately on 401/403 (P0-08)", async () => {
    const backend = createMemoryOutboxBackend();
    const stager: OutboxFileStager = {
      stageFiles: async () => [],
      cleanupCaptureFiles: async () => undefined,
    };
    const engine = createOutboxEngine(backend, stager, { now: () => 30_000 });

    const first = await engine.enqueue({
      instanceId: "inst-1",
      meta: { v: 1, inputKind: "text", text: "First" },
    });
    const second = await engine.enqueue({
      instanceId: "inst-1",
      meta: { v: 1, inputKind: "text", text: "Second" },
    });

    const uploadedIds: string[] = [];
    const releaseHolder: { resolve: () => void } = { resolve: () => undefined };
    const firstBlocked = new Promise<void>((resolve) => {
      releaseHolder.resolve = resolve;
    });

    const slowApi = stubApi(async (id) => {
      uploadedIds.push(id);
      if (id === first.id) {
        await firstBlocked;
      }
      return makeSummary(id);
    });

    // Launch 3 overlapping drains concurrently — they must serialize without duplicate uploads.
    const drain1 = engine.drain(slowApi, "inst-1");
    const drain2 = engine.drain(slowApi, "inst-1");
    const drain3 = engine.drain(slowApi, "inst-1");

    // Wait a tick for first upload to begin, then delete the second entry before it is claimed.
    await new Promise((resolve) => setTimeout(resolve, 10));
    await engine.remove(second.id);
    releaseHolder.resolve();

    await Promise.all([drain1, drain2, drain3]);
    expect(uploadedIds).toEqual([first.id]);

    // Enqueue 2 more items and verify a 401 on the first stops draining the second immediately.
    const authA = await engine.enqueue({
      instanceId: "inst-1",
      meta: { v: 1, inputKind: "text", text: "Auth A" },
    });
    const authB = await engine.enqueue({
      instanceId: "inst-1",
      meta: { v: 1, inputKind: "text", text: "Auth B" },
    });

    const authCalls: string[] = [];
    const authFailApi = stubApi(async (id) => {
      authCalls.push(id);
      throw createApiError("Unauthorized", {
        code: "UNAUTHENTICATED",
        status: 401,
        requestId: "req-401",
        details: undefined,
      });
    });

    const authRes = await engine.drain(authFailApi, "inst-1");
    expect(authRes.authFailed).toBe(true);
    expect(authCalls).toEqual([authA.id]);
    expect((await backend.getById(authA.id))?.status).toBe("retrying");
    expect((await backend.getById(authB.id))?.status).toBe("staged");
  });

  it("preflights GET /v1/captures/:id before resending an uncertain large upload and syncs transcoded file metadata (P1-02, P0-05)", async () => {
    let clock = 40_000;
    const cleaned: string[] = [];
    const backend = createMemoryOutboxBackend();
    const stager: OutboxFileStager = {
      stageFiles: async (id, files) =>
        files.map((file, ordinal) => ({
          ordinal,
          role: file.role ?? "image",
          localUri: `forkcast-outbox/${id}/0-page.jpg`,
          mimeType: "image/jpeg",
          filename: "page.jpg",
        })),
      cleanupCaptureFiles: async (id) => {
        cleaned.push(id);
      },
      resolveFileUri: (stored) => `file:///current-container/Documents/${stored}`,
    };

    const engine = createOutboxEngine(backend, stager, { now: () => clock, random: () => 0.5 });
    const entry = await engine.enqueue({
      instanceId: "inst-1",
      meta: {
        v: 1,
        inputKind: "image",
        files: [{ ordinal: 0, role: "image", mimeType: "image/heic", filename: "page.heic" }],
      },
      files: [{ uri: "file:///tmp/page.heic", mimeType: "image/heic", filename: "page.heic" }],
    });

    // meta.files must reflect the transcoded JPEG mimeType & filename from staging.
    expect(entry.meta.files).toEqual([
      { ordinal: 0, role: "image", mimeType: "image/jpeg", filename: "page.jpg" },
    ]);

    // First attempt times out / loses the 202 response after the server actually accepted it.
    let seenResolvedUri: string | undefined;
    const flakyApi: ApiClient = {
      baseUrl: "https://cook.test",
      call: jest.fn(),
      uploadCapture: async (_id, _meta, files) => {
        seenResolvedUri = files?.[0]?.uri;
        throw createApiError("Connection reset", {
          code: "NETWORK",
          status: 0,
          requestId: null,
          details: undefined,
        });
      },
      uploadCover: jest.fn(),
      assetImageSource: jest.fn(),
    };

    await engine.drain(flakyApi, "inst-1");
    expect(seenResolvedUri).toBe(
      `file:///current-container/Documents/forkcast-outbox/${entry.id}/0-page.jpg`,
    );
    expect(await engine.getNextAttemptAt("inst-1")).toBe(clock + BACKOFF_MIN_MS);

    // On retry, preflight GET /v1/captures/:id sees the capture already exists and skips re-uploading!
    clock += BACKOFF_MIN_MS;
    const uploadSpy = jest.fn(async (id: string) => makeSummary(id));
    const preflightApi: ApiClient = {
      baseUrl: "https://cook.test",
      call: jest.fn(async () => ({
        ...makeSummary(entry.id),
        draft: null,
        evidenceSummary: [],
      })) as ApiClient["call"],
      uploadCapture: uploadSpy,
      uploadCover: jest.fn(),
      assetImageSource: jest.fn(),
    };

    const retryRes = await engine.drain(preflightApi, "inst-1");
    expect(retryRes.sentIds).toEqual([entry.id]);
    expect(uploadSpy).not.toHaveBeenCalled();
    expect(cleaned).toEqual([entry.id]);
  });
});

it("reports file staging in page order without storing the UI callback", async () => {
  const onStageFile = jest.fn();
  const engine = createOutboxEngine(createMemoryOutboxBackend(), {
    stageFiles: async (_id, files, report) =>
      files.map((file, ordinal) => {
        report?.(ordinal);
        return {
          ordinal,
          localUri: file.uri,
          role: "image",
          mimeType: file.mimeType,
          filename: file.filename,
        };
      }),
    cleanupCaptureFiles: async () => undefined,
  });
  const entry = await engine.enqueue({
    instanceId: "home",
    onStageFile,
    meta: { v: 1, inputKind: "image" },
    files: ["b", "a"].map((name) => ({
      filename: name,
      mimeType: "image/jpeg",
      uri: `file:///${name}`,
    })),
  });
  expect(onStageFile.mock.calls).toEqual([[0], [1]]);
  expect(entry.meta.files?.map((file) => file.filename)).toEqual(["b", "a"]);
  expect(entry).not.toHaveProperty("onStageFile");
});
