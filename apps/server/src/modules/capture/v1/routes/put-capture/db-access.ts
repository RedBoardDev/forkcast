import {
  CAPTURE_STATUSES,
  type CaptureMeta,
  ERROR_CODES,
  sourceKindSchema,
} from "@forkcast/core/contracts";
import type { CaptureQueuePort } from "../../../../../infra/adapters/queue/port";
import type { StagedBlob } from "../../../../../infra/adapters/storage/port";
import { Prisma } from "../../../../../infra/db/generated/client";
import type { Database } from "../../../../../infra/db/port";
import { AppError } from "../../../../../kit/errors/app-error";
import {
  isTemporaryMedia,
  isUploadMedia,
  RAW_MEDIA_TTL_MS,
  type UploadMediaKind,
} from "../../domain/media-policy";
import { CAPTURE_SUMMARY_SELECT, type CaptureSummaryRow } from "../../shared/capture-view";
import { EVIDENCE_ORDER } from "../../shared/evidence-order";
import { prepareCaptureInput } from "./prepare-input";

export interface UploadedCaptureFile {
  readonly ordinal: number;
  readonly role: string;
  readonly kind: UploadMediaKind;
  readonly mimeType: string;
  readonly filename: string | null;
  readonly blob: StagedBlob;
}

export interface CreateCaptureInput {
  readonly id: string;
  readonly meta: CaptureMeta;
  readonly files: readonly UploadedCaptureFile[];
  readonly captureQueue: CaptureQueuePort;
}

export const findExistingCaptureSummary = (
  db: Database,
  id: string,
): Promise<CaptureSummaryRow | null> =>
  db.prisma.capture.findUnique({ where: { id }, select: CAPTURE_SUMMARY_SELECT });

export type CreateCaptureResult =
  | { readonly created: false; readonly row: CaptureSummaryRow }
  | { readonly created: true; readonly row: CaptureSummaryRow };

/**
 * Atomically persists assets, capture row, inherited + new evidence, and enqueues the
 * pg-boss capture job inside one Prisma transaction.
 */
export const createCaptureAndEnqueue = async (
  db: Database,
  input: CreateCaptureInput,
): Promise<CreateCaptureResult> => {
  const prepared = prepareCaptureInput(input.meta);
  try {
    return await db.prisma.$transaction(async (tx) => {
      // Serialize identical retries before a superseding request can discard their shared parent.
      const uploadLock = `forkcast_upload_${input.id.toLowerCase()}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${uploadLock}))`;
      const existing = await tx.capture.findUnique({
        where: { id: input.id },
        select: CAPTURE_SUMMARY_SELECT,
      });
      if (existing !== null) {
        return { created: false, row: existing } as const;
      }

      const now = new Date();
      let { sourceUrl, sourceUrlNorm, sourceKind, localeHint, titleHint } = prepared;

      const evidenceToInsert: Prisma.CaptureEvidenceCreateManyInput[] = [];

      // Atomic supersession: lock parent, verify non-committed & not already superseded, inherit evidence & URL, discard parent.
      if (input.meta.supersedesId !== undefined) {
        const parents = await tx.$queryRaw<
          {
            id: string;
            status: string;
            source_url: string | null;
            source_url_norm: string | null;
            source_kind: string | null;
            locale_hint: string | null;
            title_hint: string | null;
          }[]
        >`
          SELECT "id", "status", "source_url", "source_url_norm", "source_kind", "locale_hint", "title_hint"
          FROM "capture"
          WHERE "id" = ${input.meta.supersedesId}::uuid
          FOR UPDATE
        `;
        const parent = parents[0];
        if (parent === undefined) {
          throw new AppError({
            code: ERROR_CODES.NOT_FOUND,
            status: 404,
            message: "Superseded capture not found",
          });
        }
        if (
          parent.status !== CAPTURE_STATUSES.NEEDS_INPUT &&
          parent.status !== CAPTURE_STATUSES.FAILED
        ) {
          throw new AppError({
            code: ERROR_CODES.INVALID_TRANSITION,
            status: 409,
            message: `Cannot supersede a capture in status '${parent.status}'; only 'needs_input' or 'failed' captures can be superseded`,
          });
        }

        const alreadySuperseded = await tx.capture.findFirst({
          where: { supersedesId: parent.id },
          select: { id: true },
        });
        if (alreadySuperseded !== null) {
          throw new AppError({
            code: ERROR_CODES.CONFLICT,
            status: 409,
            message: "Capture has already been superseded",
          });
        }

        if (sourceUrl === null && parent.source_url !== null) {
          sourceUrl = parent.source_url;
          sourceUrlNorm = parent.source_url_norm;
          sourceKind =
            parent.source_kind === null ? null : sourceKindSchema.parse(parent.source_kind);
        }
        if (localeHint === null && parent.locale_hint !== null) {
          localeHint = parent.locale_hint;
        }
        if (titleHint === null && parent.title_hint !== null) {
          titleHint = parent.title_hint;
        }

        const parentEvidence = await tx.captureEvidence.findMany({
          where: { captureId: parent.id },
          orderBy: EVIDENCE_ORDER,
        });
        for (const ev of parentEvidence) {
          evidenceToInsert.push({
            captureId: input.id,
            partKey: `inherited:${ev.partKey}`,
            ordinal: ev.ordinal,
            kind: ev.kind,
            role: ev.role,
            textContent: ev.textContent,
            assetId: ev.assetId,
            expiresAt: ev.expiresAt,
            ...(ev.meta !== null ? { meta: ev.meta as Prisma.InputJsonValue } : {}),
            inheritedFromId: parent.id,
          });
        }

        await tx.capture.update({
          where: { id: parent.id },
          data: {
            status: CAPTURE_STATUSES.DISCARDED,
            attemptToken: { increment: 1 },
            updatedAt: now,
          },
        });
      }

      // Upsert content-addressed assets under per-sha256 advisory locks (sorted to prevent deadlocks with GC).
      const mediaExpiresAt = new Date(now.getTime() + RAW_MEDIA_TTL_MS);
      const sortedShas = [...new Set(input.files.map((f) => f.blob.sha256))].sort();
      for (const sha of sortedShas) {
        const lockKey = `forkcast_asset_${sha}`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
      }

      const assetIdsByOrdinal = new Map<number, string>();
      for (const file of input.files) {
        const isEphemeralMedia = isTemporaryMedia(file.kind);
        const asset = await tx.asset.upsert({
          where: { sha256: file.blob.sha256 },
          update: { expiresAt: isEphemeralMedia ? mediaExpiresAt : null },
          create: {
            sha256: file.blob.sha256,
            mimeType: file.mimeType,
            bytes: file.blob.bytes,
            storageKey: file.blob.storageKey,
            ...(isEphemeralMedia ? { expiresAt: mediaExpiresAt } : {}),
          },
          select: { id: true },
        });
        assetIdsByOrdinal.set(file.ordinal, asset.id);
      }

      await tx.capture.create({
        data: {
          id: input.id,
          inputKind: input.meta.inputKind,
          intent: input.meta.intent,
          status: CAPTURE_STATUSES.QUEUED,
          runNo: 1,
          attemptToken: 0,
          sourceKind,
          sourceUrl,
          sourceUrlNorm,
          localeHint,
          titleHint,
          supersedesId: input.meta.supersedesId ?? null,
          createdAt: now,
          updatedAt: now,
        },
      });

      for (const row of prepared.evidence) {
        evidenceToInsert.push({ captureId: input.id, ...row });
      }

      for (const file of input.files) {
        const assetId = assetIdsByOrdinal.get(file.ordinal) ?? null;
        const isEphemeralMedia = isTemporaryMedia(file.kind);
        evidenceToInsert.push({
          captureId: input.id,
          partKey: `file:${file.ordinal}`,
          ordinal: file.ordinal,
          kind: file.kind,
          role: file.role,
          assetId,
          ...(isEphemeralMedia ? { expiresAt: mediaExpiresAt } : {}),
          meta: {
            mimeType: file.mimeType,
            bytes: file.blob.bytes,
            ...(file.filename !== null ? { filename: file.filename } : {}),
          },
        });
      }

      if (evidenceToInsert.length > 0) {
        await tx.captureEvidence.createMany({ data: evidenceToInsert });
      }

      const isHeavy =
        isUploadMedia(input.meta.inputKind) ||
        evidenceToInsert.some((ev) => isUploadMedia(ev.kind));
      const jobId = await input.captureQueue.enqueueInTx(
        tx,
        { captureId: input.id, runNo: 1 },
        { heavy: isHeavy },
      );

      const updated = await tx.capture.update({
        where: { id: input.id },
        data: { jobId },
        select: CAPTURE_SUMMARY_SELECT,
      });

      for (const file of input.files) await file.blob.publish();
      return { created: true, row: updated } as const;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const target = String(error.meta?.target ?? "");
      if (target.includes("supersedes_id")) {
        throw new AppError({
          code: ERROR_CODES.CONFLICT,
          status: 409,
          message: "Capture has already been superseded",
          cause: error,
        });
      }
      // Concurrent idempotent PUT with same capture ID.
      const existing = await findExistingCaptureSummary(db, input.id);
      if (existing !== null) return { created: false, row: existing };
    }
    throw error;
  }
};
