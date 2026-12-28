import { buffer as readBuffer } from "node:stream/consumers";
import { CAPTURE_REASON_CODES, ERROR_CODES } from "@forkcast/core/contracts";
import { captureCapabilities } from "../../../../../app/capture-capabilities";
import type { CaptureAdapters } from "../../../../../app/deps";
import type { TranscribeInput } from "../../../../../infra/adapters/ai/port";
import type { StoragePort } from "../../../../../infra/adapters/storage/port";
import { AppError } from "../../../../../kit/errors/app-error";
import { expiredMedia, type NeedsInput, needsInput } from "../../domain/outcome";
import type { Speech } from "../../sources/media";
import type { VideoReader } from "../../sources/video/acquire";
import type { VoiceReader } from "../../sources/voice/acquire";
import type { AttemptGuard } from "../run-attempt";

export const speechReader = (
  adapters: Pick<CaptureAdapters, "ai" | "transcription">,
  attempt: AttemptGuard,
  storage: Pick<StoragePort, "stat" | "openReadStream">,
  localeHint: string | null,
): VoiceReader & Pick<VideoReader, "transcribeTrack"> => {
  const provider = adapters.transcription;
  const capabilities = captureCapabilities(adapters);
  const call = async (input: TranscribeInput, optional: boolean): Promise<Speech | NeedsInput> => {
    await attempt.checkCurrent();
    try {
      const result = await provider.transcribe({
        ...input,
        signal: attempt.signal,
        language: localeHint ?? undefined,
      });
      attempt.signal?.throwIfAborted();
      return result;
    } catch (error) {
      attempt.signal?.throwIfAborted();
      if (optional || (error instanceof AppError && error.code === ERROR_CODES.UNSUPPORTED_FILE)) {
        return needsInput(
          CAPTURE_REASON_CODES.UNREADABLE_MEDIA,
          "Could not transcribe the audio file",
        );
      }
      throw error;
    }
  };

  return {
    async transcribeRecording(asset) {
      if (!capabilities.recipeAi)
        return needsInput(
          CAPTURE_REASON_CODES.AI_UNCONFIGURED,
          "AI provider is not configured on this server",
        );
      if (!capabilities.voice)
        return needsInput(
          CAPTURE_REASON_CODES.ASR_UNCONFIGURED,
          "Audio transcription is not configured on this server",
        );
      const stat = await storage.stat(asset.storageKey);
      if (stat === null) return expiredMedia("Audio file is missing from storage");
      const audio = await readBuffer(storage.openReadStream(asset.storageKey));
      return call({ audio, mimeType: asset.mimeType }, false);
    },
    async transcribeTrack(track, durationSec) {
      if (!capabilities.video || !provider.enabled) return null;
      return call(
        { audio: track.buffer, durationSec, filename: track.filename, mimeType: track.mimeType },
        true,
      );
    },
  };
};
