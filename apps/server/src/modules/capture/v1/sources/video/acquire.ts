import { CAPTURE_REASON_CODES } from "@forkcast/core/contracts";
import type {
  ExtractedAudioTrack,
  VideoProcessResult,
} from "../../../../../infra/adapters/media/port";
import { type AssetRef, type Evidence, type EvidenceDraft, isRecord } from "../../domain/evidence";
import { RAW_MEDIA_TTL_MS } from "../../domain/media-policy";
import { expiredMedia, type NeedsInput, needsInput } from "../../domain/outcome";
import { type MediaResult, type Speech, transcriptDraft } from "../media";
import type { CaptureSource } from "../source";

interface VideoInput {
  readonly row: Evidence;
  readonly hasTranscript: boolean;
  readonly frames: readonly Evidence[];
}

export interface VideoReader {
  setExpiry(row: Evidence, expiresAt: Date): Promise<void>;
  exists(asset: AssetRef): Promise<boolean>;
  decode(asset: AssetRef): Promise<VideoProcessResult | null>;
  transcribeTrack(
    track: ExtractedAudioTrack,
    durationSec: number,
  ): Promise<Speech | NeedsInput | null>;
}

const framesComplete = async (rows: readonly Evidence[], now: Date, reader: VideoReader) => {
  if (rows.length === 0) return false;
  for (const [index, frame] of rows.entries()) {
    if (
      frame.ordinal !== index ||
      frame.asset === null ||
      (frame.expiresAt !== null && frame.expiresAt <= now) ||
      !isRecord(frame.meta) ||
      frame.meta.totalFrames !== rows.length ||
      !(await reader.exists(frame.asset))
    )
      return false;
  }
  return true;
};

export const videoSource: CaptureSource<VideoInput, VideoReader, Promise<MediaResult>> = {
  id: "video",
  rev: 1,
  async acquire({ row, frames, hasTranscript }, reader) {
    const now = new Date();
    if (row.asset === null || (row.expiresAt !== null && row.expiresAt <= now)) {
      return expiredMedia("Video asset is no longer available");
    }
    const expiresAt = row.expiresAt ?? new Date(now.getTime() + RAW_MEDIA_TTL_MS);
    if (row.expiresAt === null) await reader.setExpiry(row, expiresAt);
    if (await framesComplete(frames, now, reader)) return { kind: "acquired" };

    const video = await reader.decode(row.asset);
    if (video === null) return expiredMedia("Video file is missing from storage");
    if (!video.ok) return needsInput(CAPTURE_REASON_CODES.UNREADABLE_MEDIA, video.message);

    const warnings: string[] = [];
    let transcript: EvidenceDraft | undefined;
    if (video.hasAudio && video.audio === null) {
      warnings.push("Could not read the audio track. Check the recipe against the video.");
    }
    if (video.audio !== null && !hasTranscript) {
      const speech = await reader.transcribeTrack(video.audio, video.durationMs / 1000);
      if (speech !== null && "kind" in speech) {
        warnings.push(
          "Audio track transcription failed. Recipe was extracted from video keyframes only.",
        );
      } else if (speech !== null) {
        transcript = transcriptDraft(row, speech);
      }
    }
    return { kind: "acquired", transcript, warnings, frames: { video, expiresAt } };
  },
};
