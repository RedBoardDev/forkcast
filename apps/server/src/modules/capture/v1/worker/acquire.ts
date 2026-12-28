import {
  CAPTURE_REASON_CODES,
  type CaptureReasonCode,
  EVIDENCE_KINDS,
} from "@forkcast/core/contracts";
import type { PageFetchPort } from "../../../../infra/adapters/http/port";
import { AppError } from "../../../../kit/errors/app-error";
import { type Evidence, type EvidenceDraft, hasText } from "../domain/evidence";
import { type NeedsInput, needsInput } from "../domain/outcome";
import { type PhotoProcessor, selectPhotos } from "../sources/image/acquire";
import type { MediaResult, VideoFrames } from "../sources/media";
import { distillPage, type PageInput, type PageReader, type UrlSource } from "../sources/page";
import { sources } from "../sources/registry";
import { matchSource } from "../sources/source";
import type { VideoReader } from "../sources/video/acquire";
import type { VoiceReader } from "../sources/voice/acquire";

export interface Acquisition {
  readonly kind: "acquired";
  readonly replacing: boolean;
  readonly skippedImageIds: ReadonlySet<string>;
  readonly warnings: readonly string[];
  readonly emptyReason: CaptureReasonCode | undefined;
}

export interface AcquisitionPorts {
  readonly page: PageFetchPort;
  readonly voice: VoiceReader;
  readonly video: VideoReader;
  readonly image: PhotoProcessor;
  checkCurrent(): Promise<void>;
  saveEvidence(rows: readonly EvidenceDraft[], titleHint?: string | null): Promise<void>;
  saveFrames(row: Evidence, frames: VideoFrames): Promise<void>;
}

interface AcquisitionInput {
  readonly sourceUrl: string | null;
  readonly localeHint: string | null;
  readonly supersedesId: string | null;
  readonly isFinalAttempt: boolean;
  readonly signal: AbortSignal | undefined;
}

const acquirePage = async (
  input: AcquisitionInput & { sourceUrl: string },
  evidence: readonly Evidence[],
  ports: Pick<AcquisitionPorts, "page" | "saveEvidence" | "checkCurrent">,
  candidates: readonly UrlSource[],
) => {
  const snapshot = evidence.flatMap(({ kind, textContent, meta }) =>
    kind === EVIDENCE_KINDS.JSONLD ||
    kind === EVIDENCE_KINDS.PAGE_META ||
    kind === EVIDENCE_KINDS.PAGE_TEXT ||
    kind === EVIDENCE_KINDS.CAPTION
      ? [{ kind, textContent, meta }]
      : [],
  );
  const part: PageInput = { url: input.sourceUrl, localeHint: input.localeHint, snapshot };
  const source = matchSource(candidates, part);
  const reader: PageReader = {
    async fetchPage() {
      await ports.checkCurrent();
      try {
        const page = await ports.page.fetchPage(
          part.url,
          input.signal ? { signal: input.signal } : {},
        );
        return { kind: "acquired", page };
      } catch (error) {
        input.signal?.throwIfAborted();
        if (
          snapshot.length > 0 ||
          evidence.some(
            (row) =>
              hasText(row) ||
              row.kind === EVIDENCE_KINDS.AUDIO ||
              row.kind === EVIDENCE_KINDS.IMAGE ||
              row.kind === EVIDENCE_KINDS.VIDEO,
          )
        ) {
          return { kind: "acquired" };
        }
        const transient = !(error instanceof AppError) || error.details?.retryable === true;
        if (transient && !input.isFinalAttempt) throw error;
        return needsInput(CAPTURE_REASON_CODES.FETCH_FAILED, "Could not fetch the recipe page");
      }
    },
  };
  const result = await source.acquire(part, reader);
  if (result.kind === "acquired" && result.page) {
    const { rows, titleHint } = distillPage({ source: "fetched", page: result.page });
    await ports.saveEvidence(
      rows.map((row) => withSource(row, source)),
      titleHint,
    );
  }
  return result;
};

const withSource = (draft: EvidenceDraft, source: { id: string; rev: number }): EvidenceDraft => ({
  ...draft,
  meta: { ...draft.meta, sourceId: source.id, sourceRev: source.rev },
});

const partId = (row: Evidence) => `${row.partKey}:${row.ordinal}`;

export const acquireCapture = async (
  input: AcquisitionInput,
  evidence: readonly Evidence[],
  ports: AcquisitionPorts,
  urlSources = sources.url,
): Promise<Acquisition | NeedsInput> => {
  const replacing =
    input.supersedesId !== null &&
    evidence.some((row) => row.inheritedFromId === null && (hasText(row) || row.asset !== null));
  let emptyReason: CaptureReasonCode | undefined;
  if (input.sourceUrl !== null) {
    const page = await acquirePage(
      { ...input, sourceUrl: input.sourceUrl },
      evidence,
      ports,
      urlSources,
    );
    if (page.kind === "needs_input") return page;
    emptyReason = page.emptyReason;
  }

  const photos = selectPhotos(evidence, replacing);
  if (photos.kind === "needs_input") return photos;
  const { skippedIds, warnings } = photos;
  const transcripts = new Set(
    evidence.filter((row) => row.kind === EVIDENCE_KINDS.TRANSCRIPT).map(partId),
  );
  const frames = Map.groupBy(
    evidence.filter((row) => row.kind === EVIDENCE_KINDS.FRAME),
    (row) => row.partKey,
  );
  // Newly fetched page evidence is only reloaded for conversion. A silent recording must
  // leave the page available to the same decision as text and images from the upload.
  const hasCompanion =
    input.sourceUrl !== null ||
    evidence.some(
      (row) =>
        hasText(row) || row.kind === EVIDENCE_KINDS.IMAGE || row.kind === EVIDENCE_KINDS.VIDEO,
    );

  for (const row of evidence) {
    input.signal?.throwIfAborted();
    if (skippedIds.has(row.id)) continue;
    const hasTranscript = transcripts.has(partId(row));
    let result: MediaResult;
    switch (row.kind) {
      case EVIDENCE_KINDS.AUDIO:
        result = await sources.audio.acquire({ row, hasTranscript, hasCompanion }, ports.voice);
        break;
      case EVIDENCE_KINDS.VIDEO:
        result = await sources.video.acquire(
          { row, hasTranscript, frames: frames.get(`${row.partKey}:frame`) ?? [] },
          ports.video,
        );
        break;
      case EVIDENCE_KINDS.IMAGE:
        result = await sources.image.acquire(row, ports.image);
        break;
      default:
        continue;
    }
    if (result.kind === "needs_input") {
      if (!replacing || row.inheritedFromId === null) return result;
      if (row.kind === EVIDENCE_KINDS.IMAGE) skippedIds.add(row.id);
      continue;
    }
    if (result.transcript) {
      await ports.saveEvidence([withSource(result.transcript, sources[row.kind])]);
    }
    if (result.frames) await ports.saveFrames(row, result.frames);
    if (result.warnings) warnings.push(...result.warnings);
  }

  return {
    kind: "acquired",
    replacing,
    warnings,
    skippedImageIds: skippedIds,
    emptyReason,
  };
};
