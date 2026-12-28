import { CAPTURE_REASON_CODES } from "@forkcast/core/contracts";
import type {
  AiExtractedRecipe,
  AiPort,
  AiRecipeInput,
} from "../../../../../infra/adapters/ai/port";
import { type NeedsInput, needsInput } from "../../domain/outcome";
import type { AttemptGuard } from "../run-attempt";
import { isInvalidOutput } from "./errors";

export type RecipeModel = (
  input: Omit<AiRecipeInput, "signal" | "escalate">,
) => Promise<AiExtractedRecipe | NeedsInput>;

export const recipeModel =
  (ai: AiPort, attempt: AttemptGuard): RecipeModel =>
  async (request) => {
    if (!ai.enabled) {
      return needsInput(
        CAPTURE_REASON_CODES.AI_UNCONFIGURED,
        "AI provider is not configured on this server",
      );
    }
    const imageCount = request.images?.length ?? 0;
    if (ai.maxImages !== undefined && imageCount > ai.maxImages) {
      return needsInput(
        CAPTURE_REASON_CODES.UNREADABLE_MEDIA,
        `This model accepts at most ${ai.maxImages} images. Send fewer photos or paste the recipe text.`,
      );
    }

    const input = { ...request, signal: attempt.signal };
    const canRetry = imageCount > 0 && ai.canEscalate;
    await attempt.checkCurrent();
    let first: AiExtractedRecipe | undefined;
    try {
      first = await ai.extractOrGenerateRecipe(input);
    } catch (error) {
      attempt.signal?.throwIfAborted();
      if (!canRetry || !isInvalidOutput(error)) throw error;
    }
    attempt.signal?.throwIfAborted();
    if (first && !(canRetry && first.unreadableHandwriting)) return first;

    // A discarded capture must not start another request or return a stale draft.
    await attempt.checkCurrent();
    try {
      const second = await ai.extractOrGenerateRecipe({ ...input, escalate: true });
      attempt.signal?.throwIfAborted();
      return second;
    } catch (error) {
      attempt.signal?.throwIfAborted();
      if (first) return first;
      throw error;
    }
  };
