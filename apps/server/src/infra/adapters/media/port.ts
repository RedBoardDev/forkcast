import type { AssetVariant } from "@forkcast/core/contracts";

export interface NormalizedImage {
  readonly buffer: Buffer;
  readonly mimeType: "image/jpeg" | "image/png";
  readonly bytes: number;
  readonly width: number;
  readonly height: number;
  readonly thumbhash: string;
}

export interface GeneratedImageVariant {
  readonly variant: AssetVariant;
  readonly transformRev: number;
  readonly buffer: Buffer;
  readonly mimeType: "image/webp" | "image/jpeg";
  readonly bytes: number;
  readonly width: number;
  readonly height: number;
}

export interface ImageProcessorPort {
  normalizeImage(input: Buffer): Promise<NormalizedImage>;
  generateVariants(normalizedBuffer: Buffer): Promise<readonly GeneratedImageVariant[]>;
}

export const MAX_KEYFRAMES = 12;

export interface VideoAvailability {
  readonly available: boolean;
  readonly reason?: string | undefined;
}

export interface ExtractedAudioTrack {
  readonly buffer: Buffer;
  readonly mimeType: "audio/mpeg" | "audio/ogg" | "audio/mp4";
  readonly filename: string;
  readonly bytes: number;
}

export interface ExtractedVideoFrame {
  readonly buffer: Buffer;
  readonly mimeType: "image/jpeg";
  readonly bytes: number;
  readonly width: number;
  readonly height: number;
  readonly timeMs: number;
}

export interface VideoProcessInput {
  readonly inputPath: string;
  readonly signal?: AbortSignal | undefined;
}

export type VideoProcessResult =
  | {
      readonly ok: true;
      readonly durationMs: number;
      readonly width: number;
      readonly height: number;
      readonly hasAudio: boolean;
      readonly audio: ExtractedAudioTrack | null;
      readonly frames: readonly ExtractedVideoFrame[];
    }
  | {
      readonly ok: false;
      readonly reason: "unavailable" | "too_long" | "unreadable";
      readonly message: string;
    };

export interface VideoProcessorPort {
  checkAvailability(): Promise<VideoAvailability>;
  processVideo(input: VideoProcessInput): Promise<VideoProcessResult>;
}
