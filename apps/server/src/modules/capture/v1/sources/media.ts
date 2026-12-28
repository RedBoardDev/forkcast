import { scrubCaptureText } from "@forkcast/core/capture";
import { EVIDENCE_KINDS } from "@forkcast/core/contracts";
import type { TranscribeResult } from "../../../../infra/adapters/ai/port";
import type { VideoProcessResult } from "../../../../infra/adapters/media/port";
import type { Evidence, EvidenceDraft } from "../domain/evidence";
import type { NeedsInput } from "../domain/outcome";

export interface VideoFrames {
  readonly expiresAt: Date;
  readonly video: Extract<VideoProcessResult, { ok: true }>;
}

export type MediaResult =
  | NeedsInput
  | {
      readonly kind: "acquired";
      readonly transcript?: EvidenceDraft | undefined;
      readonly warnings?: readonly string[];
      readonly frames?: VideoFrames;
    };

export type Speech = TranscribeResult;

export const transcriptDraft = (row: Evidence, speech: Speech): EvidenceDraft | undefined => {
  const textContent = scrubCaptureText(speech.text, 100_000);
  if (!textContent) return undefined;
  return {
    partKey: row.partKey,
    ordinal: row.ordinal,
    kind: EVIDENCE_KINDS.TRANSCRIPT,
    role: row.kind === EVIDENCE_KINDS.VIDEO ? "video_audio_transcript" : "audio_transcript",
    textContent,
    meta: {
      language: speech.language,
      durationSec: speech.durationSec,
      segments: speech.segments.map((segment) => ({
        startSec: segment.startSec,
        endSec: segment.endSec,
        text: scrubCaptureText(segment.text, 2_000),
      })),
    },
  };
};
