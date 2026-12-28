import { CAPTURE_REASON_CODES, type CaptureDraft } from "@forkcast/core/contracts";
import { AppError } from "../../../../kit/errors/app-error";
import { isRecord } from "../domain/evidence";
import type { NeedsInput } from "../domain/outcome";
import type { Acquisition } from "./acquire";
import { isInvalidOutput } from "./providers/errors";

export const staleAttempt = new Error("Capture attempt no longer owns this run");

export interface AttemptGuard {
  readonly signal: AbortSignal | undefined;
  checkCurrent(): Promise<void>;
}

export interface AttemptState {
  findDuplicate(url: string): Promise<{ id: string; title: string } | null>;
  beginConversion(): Promise<boolean>;
  needsInput(problem: NeedsInput): Promise<void>;
  saveDraft(draft: CaptureDraft): Promise<void>;
  fail(message: string): Promise<void>;
}

interface AttemptSteps {
  acquire(): Promise<Acquisition | NeedsInput>;
  convert(acquisition: Acquisition): Promise<CaptureDraft | NeedsInput>;
}

interface RunOptions {
  readonly sourceUrlNorm: string | null;
  readonly allowDuplicate: boolean;
  readonly isFinalAttempt: boolean;
  readonly signal: AbortSignal | undefined;
}

export const runAttempt = async (
  options: RunOptions,
  state: AttemptState,
  steps: AttemptSteps,
): Promise<void> => {
  try {
    options.signal?.throwIfAborted();
    if (options.sourceUrlNorm !== null && !options.allowDuplicate) {
      const duplicate = await state.findDuplicate(options.sourceUrlNorm);
      if (duplicate) {
        await state.needsInput({
          kind: "needs_input",
          reasonCode: CAPTURE_REASON_CODES.DUPLICATE_URL,
          errorMessage: `This URL is already saved as "${duplicate.title}". Retry with allowDuplicate to import again.`,
          duplicateRecipeId: duplicate.id,
        });
        return;
      }
    }

    const acquired = await steps.acquire();
    if (acquired.kind === "needs_input") {
      await state.needsInput(acquired);
      return;
    }
    if (!(await state.beginConversion())) return;
    const result = await steps.convert(acquired);
    if ("kind" in result) await state.needsInput(result);
    else await state.saveDraft(result);
  } catch (error) {
    options.signal?.throwIfAborted();
    if (error === staleAttempt) return;
    const statusCode = isRecord(error) ? error.statusCode : undefined;
    const permanent =
      (typeof statusCode === "number" &&
        statusCode >= 400 &&
        statusCode < 500 &&
        ![408, 409, 429].includes(statusCode)) ||
      (error instanceof AppError && error.details?.retryable === false) ||
      isInvalidOutput(error);
    // Keep the run claimable while pg-boss still owns a retry.
    if (permanent || options.isFinalAttempt) {
      await state.fail(
        error instanceof AppError && error.expose
          ? error.message.slice(0, 300)
          : "Recipe extraction failed due to an unexpected error.",
      );
    }
    if (!permanent) throw error;
  }
};
