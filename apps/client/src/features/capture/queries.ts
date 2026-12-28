import {
  CAPTURE_REASON_CODES,
  CAPTURE_STATUSES,
  type CaptureDetail,
  type CaptureReasonCode,
  type CaptureStatus,
  type CaptureSummary,
  getCapture,
  getCaptureEvidence,
  listCaptures,
} from "@forkcast/core/contracts";
import { infiniteQueryOptions, type QueryClient, queryOptions } from "@tanstack/react-query";
import type { ApiClient } from "../../lib/api/client";
import { strings } from "../../lib/strings";
import type { EditorInitialValue } from "../recipe/editor-state";
import type { OutboxEntry } from "./outbox-logic";

export const isCaptureProcessing = (status: CaptureStatus): boolean =>
  status === CAPTURE_STATUSES.QUEUED ||
  status === CAPTURE_STATUSES.ACQUIRING ||
  status === CAPTURE_STATUSES.CONVERTING;

export const isCaptureAttention = (status: CaptureStatus): boolean =>
  status === CAPTURE_STATUSES.NEEDS_INPUT || status === CAPTURE_STATUSES.FAILED;

/** Adaptive 1s -> 2s -> 5s polling cadence while a capture is still being processed. */
const computeCapturePollIntervalMs = (
  status: CaptureStatus | undefined,
  updateCount: number,
): number | false => {
  if (status === undefined || !isCaptureProcessing(status)) return false;
  if (updateCount <= 3) return 1_000;
  if (updateCount <= 8) return 2_000;
  return 5_000;
};

export const mergeCapturePages = <T extends Pick<CaptureSummary, "id" | "status">>(
  pages: readonly { items: readonly T[]; actionableCount: number }[],
) => {
  const byId = new Map<string, T>();
  for (const page of pages)
    for (const item of page.items) if (!byId.has(item.id)) byId.set(item.id, item);
  const items = [...byId.values()];
  return { items, actionableCount: pages[0]?.actionableCount ?? 0 };
};

export const countDrafts = (
  pending: readonly { id: string }[],
  server?: { items: readonly Pick<CaptureSummary, "id" | "status">[]; actionableCount: number },
) => {
  const active = new Set(server?.items.map((item) => item.id));
  const processing = server?.items.filter((item) => isCaptureProcessing(item.status)).length ?? 0;
  return (
    (server?.actionableCount ?? 0) +
    processing +
    pending.filter((item) => !active.has(item.id)).length
  );
};

export const draftActivity = (
  pending: readonly Pick<OutboxEntry, "id" | "status" | "lastErrorCode">[],
  items: readonly Pick<CaptureSummary, "id" | "status">[],
) => {
  const remote = new Set(items.map((item) => item.id));
  const local = pending.filter((item) => !remote.has(item.id));
  if (
    items.some((item) => isCaptureAttention(item.status)) ||
    local.some((item) => item.status === "dead")
  )
    return "attention";
  if (items.some((item) => item.status === CAPTURE_STATUSES.DRAFT_READY)) return "ready";
  if (
    items.some(
      (item) =>
        item.status === CAPTURE_STATUSES.ACQUIRING || item.status === CAPTURE_STATUSES.CONVERTING,
    )
  )
    return "processing";
  if (local.some((item) => item.status === "uploading")) return "uploading";
  if (local.some((item) => item.status === "retrying" && item.lastErrorCode === "NETWORK"))
    return "offline";
  return "queued";
};

export const captureListOptions = (api: ApiClient) =>
  infiniteQueryOptions({
    queryKey: ["captures", "list", api.baseUrl, "open"] as const,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api.call(listCaptures, {
        query: { limit: 50, status: "open", ...(pageParam ? { cursor: pageParam } : {}) },
      }),
    getNextPageParam: (last) => last.nextCursor,
    select: (data) => mergeCapturePages(data.pages),
    refetchInterval: (query) =>
      query.state.data?.pages.some((page) =>
        page.items.some((item) => isCaptureProcessing(item.status)),
      )
        ? 2500
        : false,
  });

export const captureDetailOptions = (api: ApiClient, id: string, enabled = true) =>
  queryOptions({
    queryKey: ["captures", "detail", api.baseUrl, id] as const,
    queryFn: () => api.call(getCapture, { params: { id } }),
    enabled: enabled && id !== "",
    refetchInterval: (query) =>
      computeCapturePollIntervalMs(query.state.data?.status, query.state.dataUpdateCount),
  });

export const captureEvidenceOptions = (api: ApiClient, id: string, enabled = true) =>
  queryOptions({
    queryKey: ["captures", "evidence", api.baseUrl, id] as const,
    queryFn: () => api.call(getCaptureEvidence, { params: { id } }),
    enabled: enabled && id !== "",
  });

export const captureReasonLabel = (
  reasonCode: CaptureReasonCode | null,
  fallbackMessage?: string | null,
): string => {
  if (reasonCode !== null) {
    return strings.capture.reasons[reasonCode];
  }
  if (fallbackMessage && fallbackMessage.trim() !== "") {
    return fallbackMessage;
  }
  return strings.errors.generic;
};

const ESTIMATED_QTY_WARNING_RE =
  /^(\d+)\s+ingredient\s+quantit(?:y was|ies were)\s+not explicitly confirmed/i;

/** Localizes known English worker/verifier warning strings into natural French. */
export const localizeWorkerWarning = (raw: string): string => {
  const trimmed = raw.trim();
  if (/^Multiple recipes were found on this page/i.test(trimmed)) {
    return strings.capture.review.localizedWarnings.multipleRecipes;
  }
  if (/^Audio track transcription failed/i.test(trimmed)) {
    return strings.capture.review.localizedWarnings.audioTranscriptionFailed;
  }
  const estMatch = ESTIMATED_QTY_WARNING_RE.exec(trimmed);
  if (estMatch !== null) {
    const count = Number(estMatch[1]);
    if (Number.isFinite(count) && count > 0) {
      return strings.capture.review.localizedWarnings.estimatedQuantities(count);
    }
  }
  return trimmed;
};

export type RecoveryActionKind =
  | "open_duplicate"
  | "retry_duplicate"
  | "paste_text"
  | "screenshots"
  | "video"
  | "manual"
  | "retry";

export interface RecoveryPlan {
  readonly primary: RecoveryActionKind;
  readonly secondary: readonly RecoveryActionKind[];
}

/** Chooses a contextual primary recovery action + ordered secondary options for a failed/needs_input capture. */
export const resolveRecoveryPlan = (
  reasonCode: CaptureReasonCode | null,
  duplicateRecipeId: string | null | undefined,
): RecoveryPlan => {
  if (reasonCode === CAPTURE_REASON_CODES.DUPLICATE_URL) {
    if (duplicateRecipeId !== null && duplicateRecipeId !== undefined && duplicateRecipeId !== "") {
      return {
        primary: "open_duplicate",
        secondary: ["retry_duplicate"],
      };
    }
    return {
      primary: "retry_duplicate",
      secondary: ["manual"],
    };
  }

  if (
    reasonCode === CAPTURE_REASON_CODES.LOGIN_WALL ||
    reasonCode === CAPTURE_REASON_CODES.INSUFFICIENT_CONTENT
  ) {
    return {
      primary: "paste_text",
      secondary: ["screenshots", "video", "manual", "retry"],
    };
  }

  if (
    reasonCode === CAPTURE_REASON_CODES.AI_UNCONFIGURED ||
    reasonCode === CAPTURE_REASON_CODES.ASR_UNCONFIGURED
  ) {
    return {
      primary: "manual",
      secondary: ["retry"],
    };
  }

  if (
    reasonCode === CAPTURE_REASON_CODES.MEDIA_EXPIRED ||
    reasonCode === CAPTURE_REASON_CODES.UNREADABLE_MEDIA
  ) {
    return {
      primary: "paste_text",
      secondary: ["screenshots", "video", "manual"],
    };
  }

  return {
    primary: "paste_text",
    secondary: ["retry", "screenshots", "video", "manual"],
  };
};

export const captureDraftToEditorInitial = (capture: CaptureDetail): EditorInitialValue => {
  const draft = capture.draft;
  if (draft === null) {
    return {
      kind: "draft",
      draft: {
        title: capture.titleHint ?? "",
        origin: "manual",
        source: {
          kind: capture.sourceKind,
          url: capture.sourceUrl,
          author: null,
        },
      },
    };
  }

  return {
    kind: "draft",
    draft: {
      title: draft.title,
      description: draft.description,
      language: draft.language,
      cuisine: draft.cuisine,
      servings: draft.servings,
      servingsEstimated: draft.servingsEstimated,
      yieldLabel: draft.yieldLabel,
      times: draft.times,
      timesEstimated: draft.timesEstimated,
      groups: draft.groups.map((group) => ({
        ...(group.key !== undefined ? { key: group.key } : {}),
        title: group.title,
        lines: group.lines.map((line) => ({
          ...(line.key !== undefined ? { key: line.key } : {}),
          rawText: line.rawText,
          nameText: line.nameText,
          note: line.note,
          quantityMin: line.quantityMin,
          quantityMax: line.quantityMax,
          unitId: line.unitId,
          unitRaw: line.unitRaw,
          packSize: line.packSize,
          packUnitId: line.packUnitId,
          qtyOrigin: line.qtyOrigin,
          optional: line.optional,
          ingredientId: line.ingredientId,
          matchStatus: line.matchStatus,
          matchConfidence: line.matchConfidence,
        })),
      })),
      steps: draft.steps.map((step) => ({
        ...(step.key !== undefined ? { key: step.key } : {}),
        sectionTitle: step.sectionTitle,
        text: step.text,
        durationSec: step.durationSec,
      })),
      source: {
        kind: draft.source.kind ?? capture.sourceKind,
        url: draft.source.url ?? draft.sourceUrl ?? capture.sourceUrl,
        author: draft.source.author,
      },
      origin: draft.origin,
      imageAssetId: draft.imageAssetId,
    },
  };
};

export const invalidateCaptureQueries = (queryClient: QueryClient): Promise<void> =>
  queryClient.invalidateQueries({ queryKey: ["captures"] });

export const invalidateAfterCaptureCommit = async (queryClient: QueryClient): Promise<void> => {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ["captures"] }),
    queryClient.invalidateQueries({ queryKey: ["recipes"] }),
    queryClient.invalidateQueries({ queryKey: ["library", "facets"] }),
    queryClient.invalidateQueries({ queryKey: ["search"] }),
  ]);
};
