import { type CaptureMetaInput, getCapture } from "@forkcast/core/contracts";
import { type ApiClient, isApiError } from "../../lib/api/client";
import { budgetCaptureMeta } from "./page-distill-pure";
import { generateUuidV7 } from "./uuidv7";

export type OutboxStatus = "staged" | "uploading" | "retrying" | "sent" | "dead";

export interface OutboxFileItem {
  readonly ordinal: number;
  readonly role: string;
  readonly localUri: string;
  readonly mimeType: string;
  readonly filename: string;
  readonly blob?: Blob;
}

export interface OutboxEntry {
  readonly id: string;
  readonly handoffId: string | null;
  readonly instanceId: string | null;
  readonly status: OutboxStatus;
  readonly meta: CaptureMetaInput;
  readonly files: readonly OutboxFileItem[];
  readonly attempts: number;
  readonly nextAttemptAt: number;
  readonly lastErrorCode: string | null;
  readonly lastErrorMessage: string | null;
  readonly createdAt: number;
}

export interface EnqueueFileInput {
  readonly uri: string;
  readonly mimeType: string;
  readonly filename: string;
  readonly role?: string;
  readonly blob?: Blob;
}

export interface EnqueueCaptureInput {
  readonly id?: string;
  readonly handoffId?: string | null;
  readonly instanceId: string | null;
  readonly meta: CaptureMetaInput;
  readonly files?: readonly EnqueueFileInput[];
  readonly onStageFile?: (ordinal: number) => void;
}

export interface DrainResult {
  readonly sentIds: readonly string[];
  readonly failedIds: readonly string[];
  readonly deadIds: readonly string[];
  readonly authFailed: boolean;
}

export interface OutboxStorageBackend {
  init(): Promise<void>;
  findByHandoffId(handoffId: string, instanceId?: string | null): Promise<OutboxEntry | null>;
  getById(id: string): Promise<OutboxEntry | null>;
  insert(entry: OutboxEntry): Promise<void>;
  update(entry: OutboxEntry): Promise<void>;
  claimForUpload?(id: string, instanceId: string, nowMs: number): Promise<OutboxEntry | null>;
  pruneSentReceipts?(keepLimit: number): Promise<void>;
  remove(id: string): Promise<void>;
  listAll(): Promise<readonly OutboxEntry[]>;
  resetStaleUploading(): Promise<void>;
}

export interface OutboxFileStager {
  stageFiles(
    captureId: string,
    files: readonly EnqueueFileInput[],
    onStageFile?: (ordinal: number) => void,
  ): Promise<readonly OutboxFileItem[]>;
  cleanupCaptureFiles(captureId: string): Promise<void>;
  resolveFileUri?(localUri: string): string;
}

export const BACKOFF_MIN_MS = 5_000;
export const BACKOFF_MAX_MS = 15 * 60 * 1000;
const UPLOAD_TIMEOUT_DEFAULT_MS = 60_000;
const UPLOAD_TIMEOUT_VIDEO_MS = 180_000;
const MAX_SENT_RECEIPT_ROWS = 50;

/** Exponential backoff with ±20% jitter, bounded between 5s and 15m. */
export const computeBackoffMs = (attempts: number, random: () => number = Math.random): number => {
  const exponent = Math.max(0, attempts - 1);
  const base = Math.min(BACKOFF_MAX_MS, BACKOFF_MIN_MS * 2 ** exponent);
  const jitterFactor = 0.8 + random() * 0.4;
  return Math.max(BACKOFF_MIN_MS, Math.min(BACKOFF_MAX_MS, Math.round(base * jitterFactor)));
};

interface ClassifiedUploadError {
  readonly terminal: boolean;
  readonly authError: boolean;
  readonly code: string;
  readonly message: string;
}

/**
 * 400/413/422 are terminal client errors; 401/403 pause the queue without deleting files;
 * network/timeout/5xx/429 remain retryable with exponential backoff.
 */
const classifyUploadError = (error: unknown): ClassifiedUploadError => {
  if (isApiError(error)) {
    const authError = error.status === 401 || error.status === 403;
    const terminal = error.status === 400 || error.status === 413 || error.status === 422;
    return { terminal, authError, code: error.code, message: error.message };
  }
  return {
    terminal: false,
    authError: false,
    code: "NETWORK",
    message: error instanceof Error ? error.message : "Network error",
  };
};

const toPurgedSentReceipt = (entry: OutboxEntry): OutboxEntry => ({
  id: entry.id,
  handoffId: null,
  instanceId: entry.instanceId,
  status: "sent",
  // Strip private URLs, notes, page metadata, and file references immediately on server receipt.
  meta: {
    v: 1,
    inputKind: entry.meta.inputKind,
    intent: entry.meta.intent ?? "extract",
  },
  files: [],
  attempts: entry.attempts,
  nextAttemptAt: entry.nextAttemptAt,
  lastErrorCode: null,
  lastErrorMessage: null,
  createdAt: entry.createdAt,
});

const matchesInstance = (entry: OutboxEntry, instanceId: string | null | undefined): boolean =>
  instanceId === undefined ||
  instanceId === null ||
  entry.instanceId === null ||
  entry.instanceId === instanceId;

const isDueForUpload = (entry: OutboxEntry, instanceId: string, nowMs: number): boolean =>
  (entry.instanceId === null || entry.instanceId === instanceId) &&
  (entry.status === "staged" || (entry.status === "retrying" && entry.nextAttemptAt <= nowMs));

const uploadTimeoutForEntry = (entry: OutboxEntry): number => {
  if (
    entry.meta.inputKind === "video" ||
    entry.files.some((file) => file.mimeType.startsWith("video/") || file.role === "video")
  ) {
    return UPLOAD_TIMEOUT_VIDEO_MS;
  }
  return UPLOAD_TIMEOUT_DEFAULT_MS;
};

export const createMemoryOutboxBackend = (): OutboxStorageBackend => {
  const rows = new Map<string, OutboxEntry>();
  return {
    init: async () => undefined,
    findByHandoffId: async (handoffId, instanceId) => {
      for (const entry of rows.values()) {
        if (
          entry.status !== "sent" &&
          entry.handoffId === handoffId &&
          matchesInstance(entry, instanceId)
        ) {
          return entry;
        }
      }
      return null;
    },
    getById: async (id) => rows.get(id) ?? null,
    insert: async (entry) => {
      rows.set(entry.id, entry);
    },
    update: async (entry) => {
      if (!rows.has(entry.id)) return;
      rows.set(entry.id, entry);
    },
    claimForUpload: async (id, instanceId, nowMs) => {
      const current = rows.get(id);
      if (current === undefined || !isDueForUpload(current, instanceId, nowMs)) {
        return null;
      }
      const claimed: OutboxEntry = {
        ...current,
        instanceId,
        status: "uploading",
      };
      rows.set(id, claimed);
      return claimed;
    },
    pruneSentReceipts: async (keepLimit) => {
      const sentRows = [...rows.values()]
        .filter((entry) => entry.status === "sent")
        .sort((a, b) => b.createdAt - a.createdAt);
      for (const stale of sentRows.slice(keepLimit)) {
        rows.delete(stale.id);
      }
    },
    remove: async (id) => {
      rows.delete(id);
    },
    listAll: async () => [...rows.values()].sort((a, b) => a.createdAt - b.createdAt),
    resetStaleUploading: async () => {
      for (const [id, entry] of rows.entries()) {
        if (entry.status === "uploading") {
          rows.set(id, { ...entry, status: "staged" });
        }
      }
    },
  };
};

export const createPassthroughFileStager = (): OutboxFileStager => ({
  stageFiles: async (_captureId, files) =>
    files.map((file, ordinal) => ({
      ordinal,
      role: file.role ?? "file",
      localUri: file.uri,
      mimeType: file.mimeType,
      filename: file.filename,
      ...(file.blob !== undefined ? { blob: file.blob } : {}),
    })),
  cleanupCaptureFiles: async () => undefined,
});

export interface OutboxEngine {
  enqueue(input: EnqueueCaptureInput): Promise<OutboxEntry>;
  drain(api: ApiClient, instanceId: string): Promise<DrainResult>;
  listPending(instanceId?: string | null): Promise<readonly OutboxEntry[]>;
  getById(id: string): Promise<OutboxEntry | null>;
  getNextAttemptAt(instanceId?: string | null): Promise<number | null>;
  retry(id: string): Promise<OutboxEntry | null>;
  remove(id: string): Promise<void>;
  subscribe(listener: () => void): () => void;
}

export interface OutboxEngineDeps {
  readonly now?: () => number;
  readonly random?: () => number;
  readonly newId?: () => string;
  readonly uploadTimeoutMs?: (entry: OutboxEntry) => number;
}

export const createOutboxEngine = (
  backend: OutboxStorageBackend,
  fileStager: OutboxFileStager,
  deps: OutboxEngineDeps = {},
): OutboxEngine => {
  const now = deps.now ?? Date.now;
  const random = deps.random ?? Math.random;
  const newId = deps.newId ?? (() => generateUuidV7(now()));
  const resolveTimeoutMs = deps.uploadTimeoutMs ?? uploadTimeoutForEntry;

  const listeners = new Set<() => void>();
  let initialized = false;
  let recoveredStale = false;
  const activeDrains = new Map<string, Promise<DrainResult>>();
  const inFlightControllers = new Map<string, AbortController>();

  const emit = (): void => {
    for (const listener of listeners) {
      listener();
    }
  };

  const ensureInit = async (): Promise<void> => {
    if (!initialized) {
      await backend.init();
      initialized = true;
    }
  };

  const claimRow = async (
    id: string,
    instanceId: string,
    nowMs: number,
  ): Promise<OutboxEntry | null> => {
    if (backend.claimForUpload !== undefined) {
      return backend.claimForUpload(id, instanceId, nowMs);
    }
    const current = await backend.getById(id);
    if (current === null || !isDueForUpload(current, instanceId, nowMs)) {
      return null;
    }
    const claimed: OutboxEntry = {
      ...current,
      instanceId,
      status: "uploading",
    };
    await backend.update(claimed);
    return claimed;
  };

  const enqueue = async (input: EnqueueCaptureInput): Promise<OutboxEntry> => {
    await ensureInit();
    const handoffId = input.handoffId ?? null;
    if (handoffId !== null) {
      const existing = await backend.findByHandoffId(handoffId, input.instanceId);
      if (existing !== null && existing.status !== "sent") return existing;
    }

    const id = input.id ?? newId();
    const stagedFiles = await fileStager.stageFiles(id, input.files ?? [], input.onStageFile);
    // Synchronize meta.files from stagedFiles so client-side HEIC -> JPEG transcodes update mimeType & filename.
    const metaWithFiles: CaptureMetaInput =
      stagedFiles.length > 0
        ? {
            ...input.meta,
            files: stagedFiles.map((file) => ({
              ordinal: file.ordinal,
              role: file.role,
              mimeType: file.mimeType,
              filename: file.filename,
            })),
          }
        : input.meta;
    const budgetedMeta = budgetCaptureMeta(metaWithFiles);

    const timestamp = now();
    const entry: OutboxEntry = {
      id,
      handoffId,
      instanceId: input.instanceId,
      status: "staged",
      meta: budgetedMeta,
      files: stagedFiles,
      attempts: 0,
      nextAttemptAt: timestamp,
      lastErrorCode: null,
      lastErrorMessage: null,
      createdAt: timestamp,
    };

    try {
      await backend.insert(entry);
    } catch (error) {
      await fileStager.cleanupCaptureFiles(id);
      if (handoffId !== null) {
        const raced = await backend.findByHandoffId(handoffId, input.instanceId);
        if (raced !== null && raced.status !== "sent") return raced;
      }
      throw error;
    }

    emit();
    return entry;
  };

  const preflightAlreadyAccepted = async (
    api: ApiClient,
    entry: OutboxEntry,
  ): Promise<"accepted" | "missing" | "auth_error"> => {
    const shouldPreflight =
      entry.attempts > 0 &&
      (entry.files.length > 0 ||
        entry.meta.inputKind === "video" ||
        entry.meta.inputKind === "image" ||
        entry.meta.inputKind === "audio");
    if (!shouldPreflight) return "missing";

    try {
      const existing: unknown = await api.call(getCapture, { params: { id: entry.id } });
      if (
        existing !== null &&
        typeof existing === "object" &&
        "id" in existing &&
        existing.id === entry.id
      ) {
        return "accepted";
      }
      return "missing";
    } catch (error) {
      if (isApiError(error) && (error.status === 401 || error.status === 403)) {
        return "auth_error";
      }
      return "missing";
    }
  };

  const runDrain = async (api: ApiClient, instanceId: string): Promise<DrainResult> => {
    await ensureInit();
    if (!recoveredStale) {
      await backend.resetStaleUploading();
      recoveredStale = true;
    }

    const all = await backend.listAll();
    const currentMs = now();
    const candidates = all.filter((entry) => isDueForUpload(entry, instanceId, currentMs));

    const sentIds: string[] = [];
    const failedIds: string[] = [];
    const deadIds: string[] = [];
    let authFailed = false;

    for (const candidate of candidates) {
      // Re-read and conditionally claim each row right before upload so deleted or updated rows are skipped.
      const uploading = await claimRow(candidate.id, instanceId, now());
      if (uploading === null) continue;
      emit();

      const preflight = await preflightAlreadyAccepted(api, uploading);
      if (preflight === "accepted") {
        const stillExists = await backend.getById(uploading.id);
        if (stillExists !== null) {
          await backend.update(toPurgedSentReceipt(uploading));
          await backend.pruneSentReceipts?.(MAX_SENT_RECEIPT_ROWS);
        }
        await fileStager.cleanupCaptureFiles(uploading.id);
        sentIds.push(uploading.id);
        emit();
        continue;
      }
      if (preflight === "auth_error") {
        const stillExists = await backend.getById(uploading.id);
        if (stillExists !== null) {
          const attempts = uploading.attempts + 1;
          await backend.update({
            ...uploading,
            status: "retrying",
            attempts,
            nextAttemptAt: now() + computeBackoffMs(attempts, random),
            lastErrorCode: "UNAUTHENTICATED",
            lastErrorMessage: "Authentication required",
          });
        }
        failedIds.push(uploading.id);
        authFailed = true;
        emit();
        break;
      }

      const controller = new AbortController();
      inFlightControllers.set(uploading.id, controller);
      const timeoutMs = resolveTimeoutMs(uploading);
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        await api.uploadCapture(
          uploading.id,
          uploading.meta,
          uploading.files.map((file) => ({
            uri: fileStager.resolveFileUri?.(file.localUri) ?? file.localUri,
            mimeType: file.mimeType,
            filename: file.filename,
            role: file.role,
            ...(file.blob !== undefined ? { blob: file.blob } : {}),
          })),
          { signal: controller.signal },
        );

        const stillExists = await backend.getById(uploading.id);
        if (stillExists !== null) {
          await backend.update(toPurgedSentReceipt(uploading));
          await backend.pruneSentReceipts?.(MAX_SENT_RECEIPT_ROWS);
        }
        // Only remove local staged copies after the server confirms receipt (200/202).
        await fileStager.cleanupCaptureFiles(uploading.id);
        sentIds.push(uploading.id);
        emit();
      } catch (error) {
        const stillExists = await backend.getById(uploading.id);
        if (stillExists === null) {
          // Entry was deleted locally while upload was in flight: never resurrect it.
          await fileStager.cleanupCaptureFiles(uploading.id);
          continue;
        }

        const classified = classifyUploadError(error);
        const attempts = uploading.attempts + 1;
        const failed: OutboxEntry = classified.terminal
          ? {
              ...uploading,
              status: "dead",
              attempts,
              lastErrorCode: classified.code,
              lastErrorMessage: classified.message,
            }
          : {
              ...uploading,
              status: "retrying",
              attempts,
              nextAttemptAt: now() + computeBackoffMs(attempts, random),
              lastErrorCode: classified.code,
              lastErrorMessage: classified.message,
            };
        await backend.update(failed);
        failedIds.push(uploading.id);
        if (classified.terminal) deadIds.push(uploading.id);
        emit();

        if (classified.authError) {
          // Stop draining immediately on 401/403 so remaining items aren't hammered with a bad token.
          authFailed = true;
          break;
        }
      } finally {
        clearTimeout(timer);
        if (inFlightControllers.get(uploading.id) === controller) {
          inFlightControllers.delete(uploading.id);
        }
      }
    }

    return { sentIds, failedIds, deadIds, authFailed };
  };

  const drain = async (api: ApiClient, instanceId: string): Promise<DrainResult> => {
    while (activeDrains.has(instanceId)) {
      await activeDrains.get(instanceId);
    }
    const promise = runDrain(api, instanceId).finally(() => {
      if (activeDrains.get(instanceId) === promise) {
        activeDrains.delete(instanceId);
      }
    });
    activeDrains.set(instanceId, promise);
    return promise;
  };

  const listPending = async (instanceId?: string | null): Promise<readonly OutboxEntry[]> => {
    await ensureInit();
    const all = await backend.listAll();
    return all.filter((entry) => entry.status !== "sent" && matchesInstance(entry, instanceId));
  };

  const getById = async (id: string): Promise<OutboxEntry | null> => {
    await ensureInit();
    return backend.getById(id);
  };

  const getNextAttemptAt = async (instanceId?: string | null): Promise<number | null> => {
    const pending = await listPending(instanceId);
    let earliest: number | null = null;
    for (const entry of pending) {
      if (entry.status !== "retrying") continue;
      if (earliest === null || entry.nextAttemptAt < earliest) {
        earliest = entry.nextAttemptAt;
      }
    }
    return earliest;
  };

  const retry = async (id: string): Promise<OutboxEntry | null> => {
    await ensureInit();
    const existing = await backend.getById(id);
    if (existing === null || existing.status === "sent") return existing;
    const updated: OutboxEntry = {
      ...existing,
      status: "staged",
      nextAttemptAt: now(),
      lastErrorCode: null,
      lastErrorMessage: null,
    };
    await backend.update(updated);
    emit();
    return updated;
  };

  const remove = async (id: string): Promise<void> => {
    await ensureInit();
    const controller = inFlightControllers.get(id);
    if (controller !== undefined) {
      controller.abort();
      inFlightControllers.delete(id);
    }
    await backend.remove(id);
    await fileStager.cleanupCaptureFiles(id);
    emit();
  };

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return { enqueue, drain, listPending, getById, getNextAttemptAt, retry, remove, subscribe };
};
