import { canTransitionCapture } from "@forkcast/core/capture";
import { CAPTURE_STATUSES, captureStatusSchema, ERROR_CODES } from "@forkcast/core/contracts";
import type { CaptureQueuePort } from "../../../../../infra/adapters/queue/port";
import { Prisma } from "../../../../../infra/db/generated/client";
import type { Database } from "../../../../../infra/db/port";
import { AppError } from "../../../../../kit/errors/app-error";
import { isUploadMedia, MEDIA_LIMITS } from "../../domain/media-policy";
import {
  CAPTURE_SUMMARY_SELECT,
  type CaptureSummaryRow,
  captureNotFound,
} from "../../shared/capture-view";

export interface RetryCaptureInput {
  readonly id: string;
  readonly expectedRunNo: number;
  readonly allowDuplicate: boolean;
  readonly captureQueue: CaptureQueuePort;
}

export const retryCaptureInTx = (
  db: Database,
  input: RetryCaptureInput,
): Promise<CaptureSummaryRow> =>
  db.prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<
      { id: string; status: string; run_no: number; input_kind: string }[]
    >`
      SELECT "id", "status", "run_no", "input_kind"
      FROM "capture"
      WHERE "id" = ${input.id}::uuid
      FOR UPDATE
    `;
    const row = locked[0];
    if (row === undefined) throw captureNotFound();

    const currentStatus = captureStatusSchema.parse(row.status);
    if (!canTransitionCapture(currentStatus, CAPTURE_STATUSES.QUEUED)) {
      throw new AppError({
        code: ERROR_CODES.INVALID_TRANSITION,
        status: 409,
        message: `Capture in status '${currentStatus}' cannot be retried`,
      });
    }
    if (row.run_no !== input.expectedRunNo) {
      throw new AppError({
        code: ERROR_CODES.VERSION_CONFLICT,
        status: 409,
        message: `Expected runNo ${input.expectedRunNo}, but current runNo is ${row.run_no}`,
      });
    }

    const nextRunNo = row.run_no + 1;
    const isHeavy =
      isUploadMedia(row.input_kind) ||
      (await tx.captureEvidence.count({
        where: { captureId: row.id, kind: { in: Object.keys(MEDIA_LIMITS) } },
      })) > 0;
    const jobId = await input.captureQueue.enqueueInTx(
      tx,
      { captureId: row.id, runNo: nextRunNo, allowDuplicate: input.allowDuplicate },
      { heavy: isHeavy },
    );

    return tx.capture.update({
      where: { id: row.id },
      data: {
        status: CAPTURE_STATUSES.QUEUED,
        runNo: nextRunNo,
        attemptToken: { increment: 1 },
        jobId,
        draftJson: Prisma.DbNull,
        reasonCode: null,
        errorMessage: null,
        duplicateRecipeId: null,
        updatedAt: new Date(),
      },
      select: CAPTURE_SUMMARY_SELECT,
    });
  });
