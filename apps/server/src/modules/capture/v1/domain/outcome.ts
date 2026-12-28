import { CAPTURE_REASON_CODES, type CaptureReasonCode } from "@forkcast/core/contracts";

export interface NeedsInput {
  readonly kind: "needs_input";
  readonly reasonCode: CaptureReasonCode;
  readonly errorMessage: string;
  readonly duplicateRecipeId?: string;
}

export const needsInput = (reasonCode: CaptureReasonCode, errorMessage: string): NeedsInput => ({
  kind: "needs_input",
  reasonCode,
  errorMessage,
});

export const expiredMedia = (message: string) =>
  needsInput(CAPTURE_REASON_CODES.MEDIA_EXPIRED, message);
