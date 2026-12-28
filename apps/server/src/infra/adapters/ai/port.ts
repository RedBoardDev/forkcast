import type { CaptureIntent, FridgeScan } from "@forkcast/core/contracts";

interface AiExtractedIngredientGroup {
  readonly title: string | null;
  readonly lines: readonly string[];
}

interface AiExtractedStep {
  readonly sectionTitle: string | null;
  readonly text: string;
  readonly durationSec: number | null;
}

export interface AiExtractedRecipe {
  readonly title: string;
  readonly language: string;
  readonly description: string | null;
  readonly cuisine: string | null;
  readonly servings: number | null;
  readonly servingsEstimated: boolean;
  readonly yieldLabel: string | null;
  readonly prepMin: number | null;
  readonly cookMin: number | null;
  readonly totalMin: number | null;
  readonly timesEstimated: boolean;
  readonly author: string | null;
  readonly groups: readonly AiExtractedIngredientGroup[];
  readonly steps: readonly AiExtractedStep[];
  readonly warnings: readonly string[];
  readonly unreadableHandwriting?: boolean | undefined;
  readonly uncertainLines?: readonly string[] | undefined;
}

export interface AiImagePart {
  readonly data: Buffer;
  readonly mimeType: string;
  readonly label: string;
}

export type AiMediaMode = "text" | "photo_pages" | "video_frames";

export interface AiRecipeInput {
  readonly signal?: AbortSignal | undefined;
  readonly intent: CaptureIntent;
  readonly localeHint?: string | undefined;
  readonly sourceUrl?: string | undefined;
  readonly evidenceText: string;
  readonly images?: readonly AiImagePart[] | undefined;
  readonly mediaMode?: AiMediaMode | undefined;
  readonly escalate?: boolean | undefined;
}

export interface AiPort {
  readonly enabled: boolean;
  readonly canEscalate?: boolean;
  readonly maxImages?: number | undefined;
  extractOrGenerateRecipe(input: AiRecipeInput): Promise<AiExtractedRecipe>;
}

export interface TranscribeInput {
  readonly signal?: AbortSignal | undefined;
  readonly durationSec?: number | undefined;
  readonly audio: Buffer;
  readonly mimeType: string;
  readonly filename?: string | undefined;
  readonly language?: string | undefined;
}

export interface TranscriptSegment {
  readonly startSec: number;
  readonly endSec: number;
  readonly text: string;
}

export interface TranscribeResult {
  readonly text: string;
  readonly language: string | null;
  readonly durationSec: number | null;
  readonly segments: readonly TranscriptSegment[];
}

export interface TranscriptionPort {
  readonly enabled: boolean;
  transcribe(input: TranscribeInput): Promise<TranscribeResult>;
}

export interface FridgeVisionPort {
  readonly enabled: boolean;
  scan(image: Pick<AiImagePart, "data" | "mimeType">, signal: AbortSignal): Promise<FridgeScan>;
}
