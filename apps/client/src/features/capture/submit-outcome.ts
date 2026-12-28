import { strings } from "../../lib/strings";
import type { DrainResult, OutboxEntry } from "./outbox-logic";

export type CaptureSubmitOutcome =
  | { readonly kind: "sent"; readonly captureId: string }
  | { readonly kind: "offline_queued"; readonly captureId: string }
  | { readonly kind: "rejected"; readonly message: string }
  | { readonly kind: "auth_required"; readonly message: string }
  | { readonly kind: "web_retryable"; readonly message: string };

const errorMessageForCode = (code: string | null | undefined): string => {
  if (code !== null && code !== undefined && code in strings.errors) {
    return strings.errors[code as keyof typeof strings.errors];
  }
  return strings.errors.UNPROCESSABLE;
};

/**
 * Classifies the result of enqueue + drain honestly across native and web:
 * - 400/413/422 terminal rejections are NEVER misreported as "saved offline".
 * - Web (`isDurableOffline === false`) never promises offline persistence across refresh.
 */
export const classifyCaptureSubmitOutcome = (input: {
  readonly entryId: string;
  readonly instanceId: string | null;
  readonly isDurableOffline: boolean;
  readonly drainResult: DrainResult | null;
  readonly receipt?: Pick<OutboxEntry, "id" | "status" | "lastErrorCode"> | null;
  readonly deadErrorCode?: string | null;
}): CaptureSubmitOutcome => {
  if (input.instanceId === null) {
    return input.isDurableOffline
      ? { kind: "offline_queued", captureId: input.entryId }
      : { kind: "auth_required", message: strings.errors.UNAUTHENTICATED };
  }

  // Another foreground drain may have finished this upload while ours waited for its turn.
  if (input.receipt?.id === input.entryId) {
    if (input.receipt.status === "sent") return { kind: "sent", captureId: input.entryId };
    if (input.receipt.status === "dead")
      return { kind: "rejected", message: errorMessageForCode(input.receipt.lastErrorCode) };
  }
  const drain = input.drainResult;
  if (drain !== null) {
    if (drain.sentIds.includes(input.entryId)) {
      return { kind: "sent", captureId: input.entryId };
    }
    if (drain.deadIds.includes(input.entryId)) {
      return { kind: "rejected", message: errorMessageForCode(input.deadErrorCode) };
    }
    if (drain.authFailed) {
      return { kind: "auth_required", message: strings.errors.UNAUTHENTICATED };
    }
  }

  return input.isDurableOffline
    ? { kind: "offline_queued", captureId: input.entryId }
    : { kind: "web_retryable", message: strings.capture.forms.webOfflineError };
};
