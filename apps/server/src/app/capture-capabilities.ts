import type { Meta } from "@forkcast/core/contracts";
import { MAX_KEYFRAMES } from "../infra/adapters/media/port";
import type { CaptureAdapters } from "./deps";

export const captureCapabilities = ({
  ai,
  transcription,
}: Pick<CaptureAdapters, "ai" | "transcription">): NonNullable<Meta["capabilities"]> => ({
  recipeAi: ai.enabled,
  voice: ai.enabled && transcription.enabled,
  video: ai.enabled && (ai.maxImages === undefined || ai.maxImages >= MAX_KEYFRAMES),
  maxImages: ai.maxImages ?? null,
});
