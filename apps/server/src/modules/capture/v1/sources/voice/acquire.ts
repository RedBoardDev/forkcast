import { CAPTURE_REASON_CODES } from "@forkcast/core/contracts";
import type { AssetRef, Evidence } from "../../domain/evidence";
import { expiredMedia, type NeedsInput, needsInput } from "../../domain/outcome";
import { type MediaResult, type Speech, transcriptDraft } from "../media";
import type { CaptureSource } from "../source";

interface VoiceInput {
  readonly row: Evidence;
  readonly hasTranscript: boolean;
  readonly hasCompanion: boolean;
}

export interface VoiceReader {
  transcribeRecording(asset: AssetRef): Promise<Speech | NeedsInput>;
}

export const voiceSource: CaptureSource<VoiceInput, VoiceReader, Promise<MediaResult>> = {
  id: "voice",
  rev: 1,
  async acquire({ row, hasTranscript, hasCompanion }, reader) {
    if (hasTranscript) return { kind: "acquired" };
    if (row.asset === null || (row.expiresAt !== null && row.expiresAt <= new Date())) {
      return expiredMedia("Audio asset is no longer available");
    }
    const result = await reader.transcribeRecording(row.asset);
    if ("kind" in result) return result;
    const transcript = transcriptDraft(row, result);
    if (transcript === undefined && !hasCompanion) {
      return needsInput(
        CAPTURE_REASON_CODES.INSUFFICIENT_CONTENT,
        "No speech was detected in the recording",
      );
    }
    return { kind: "acquired", transcript };
  },
};
