import { EVIDENCE_KINDS } from "@forkcast/core/contracts";

export const MEDIA_LIMITS = {
  [EVIDENCE_KINDS.IMAGE]: 10,
  [EVIDENCE_KINDS.AUDIO]: 1,
  [EVIDENCE_KINDS.VIDEO]: 1,
} as const;

export type UploadMediaKind = keyof typeof MEDIA_LIMITS;

export const isUploadMedia = (kind: string): kind is UploadMediaKind =>
  Object.hasOwn(MEDIA_LIMITS, kind);

export const isTemporaryMedia = (kind: UploadMediaKind): boolean =>
  kind === EVIDENCE_KINDS.AUDIO || kind === EVIDENCE_KINDS.VIDEO;

export const RAW_MEDIA_TTL_MS = 7 * 24 * 60 * 60 * 1000;
