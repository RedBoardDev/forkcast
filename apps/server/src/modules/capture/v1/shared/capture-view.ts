import {
  type CaptureDetail,
  type CaptureDraft,
  type CaptureEvidenceSummaryItem,
  type CaptureSummary,
  captureDraftSchema,
  captureInputKindSchema,
  captureIntentSchema,
  captureStatusSchema,
  captureSummarySchema,
  ERROR_CODES,
  evidenceKindSchema,
  sourceKindSchema,
} from "@forkcast/core/contracts";
import type { Prisma } from "../../../../infra/db/generated/client";
import { AppError } from "../../../../kit/errors/app-error";
import { EVIDENCE_ORDER } from "./evidence-order";

export const CAPTURE_DETAIL_INCLUDE = {
  evidence: {
    orderBy: EVIDENCE_ORDER,
    select: {
      id: true,
      partKey: true,
      ordinal: true,
      kind: true,
      role: true,
      assetId: true,
      textContent: true,
      inheritedFromId: true,
      createdAt: true,
    },
  },
} satisfies Prisma.CaptureInclude;

export const CAPTURE_SUMMARY_SELECT = {
  id: true,
  inputKind: true,
  intent: true,
  status: true,
  runNo: true,
  sourceKind: true,
  sourceUrl: true,
  titleHint: true,
  reasonCode: true,
  errorMessage: true,
  draftVersion: true,
  committedRecipeId: true,
  duplicateRecipeId: true,
  supersedesId: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.CaptureSelect;

export type CaptureSummaryRow = Prisma.CaptureGetPayload<{
  select: typeof CAPTURE_SUMMARY_SELECT;
}>;

export type CaptureDetailRow = Prisma.CaptureGetPayload<{
  include: typeof CAPTURE_DETAIL_INCLUDE;
}>;

export const toCaptureSummary = (row: CaptureSummaryRow): CaptureSummary => {
  const reasonCode = captureSummarySchema.shape.reasonCode.parse(row.reasonCode);
  return {
    id: row.id,
    inputKind: captureInputKindSchema.parse(row.inputKind),
    intent: captureIntentSchema.parse(row.intent),
    status: captureStatusSchema.parse(row.status),
    runNo: row.runNo,
    sourceKind: row.sourceKind === null ? null : sourceKindSchema.parse(row.sourceKind),
    sourceUrl: row.sourceUrl,
    titleHint: row.titleHint,
    reasonCode,
    errorMessage: row.reasonCode === reasonCode ? row.errorMessage : null,
    draftVersion: row.draftVersion,
    committedRecipeId: row.committedRecipeId,
    duplicateRecipeId: row.duplicateRecipeId,
    supersedesId: row.supersedesId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
};

const parseDraftJson = (value: Prisma.JsonValue | null): CaptureDraft | null => {
  if (value === null) return null;
  const parsed = captureDraftSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

export const toCaptureDetail = (row: CaptureDetailRow): CaptureDetail => {
  const evidenceSummary: CaptureEvidenceSummaryItem[] = row.evidence.map((ev) => ({
    id: ev.id,
    partKey: ev.partKey,
    ordinal: ev.ordinal,
    kind: evidenceKindSchema.parse(ev.kind),
    role: ev.role,
    assetId: ev.assetId,
    textLength: ev.textContent === null ? null : ev.textContent.length,
    inheritedFromId: ev.inheritedFromId,
    createdAt: ev.createdAt.toISOString(),
  }));

  return {
    ...toCaptureSummary(row),
    draft: parseDraftJson(row.draftJson),
    evidenceSummary,
  };
};

export const captureNotFound = (): AppError =>
  new AppError({ code: ERROR_CODES.NOT_FOUND, status: 404, message: "Capture not found" });
