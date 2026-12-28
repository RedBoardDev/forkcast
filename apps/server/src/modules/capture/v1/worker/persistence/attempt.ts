import {
  CAPTURE_REASON_CODES,
  CAPTURE_STATUSES,
  captureIntentSchema,
} from "@forkcast/core/contracts";
import type { CaptureJobPayload } from "../../../../../infra/adapters/queue/port";
import type { Prisma } from "../../../../../infra/db/generated/client";
import type { Database } from "../../../../../infra/db/port";
import { type AttemptState, staleAttempt } from "../run-attempt";

const active = [CAPTURE_STATUSES.ACQUIRING, CAPTURE_STATUSES.CONVERTING];

export const claimCapture = async (db: Database, payload: CaptureJobPayload) => {
  const [row] = await db.prisma.capture.updateManyAndReturn({
    where: {
      id: payload.captureId,
      runNo: payload.runNo,
      status: { in: [CAPTURE_STATUSES.QUEUED, ...active] },
    },
    data: {
      status: CAPTURE_STATUSES.ACQUIRING,
      attemptToken: { increment: 1 },
      reasonCode: null,
      errorMessage: null,
      duplicateRecipeId: null,
      updatedAt: new Date(),
    },
    select: {
      id: true,
      runNo: true,
      attemptToken: true,
      intent: true,
      sourceUrl: true,
      sourceUrlNorm: true,
      localeHint: true,
      supersedesId: true,
    },
  });
  return row ? { ...row, intent: captureIntentSchema.parse(row.intent) } : null;
};

export interface Fence {
  readonly id: string;
  readonly runNo: number;
  readonly attemptToken: number;
  readonly signal: AbortSignal | undefined;
}

const activeAttempt = ({ id, runNo, attemptToken }: Fence) => ({
  id,
  runNo,
  attemptToken,
  status: { in: active },
});

export const checkCurrent = async (db: Database, fence: Fence): Promise<void> => {
  fence.signal?.throwIfAborted();
  const current = await db.prisma.capture.findUnique({
    where: activeAttempt(fence),
    select: { id: true },
  });
  fence.signal?.throwIfAborted();
  if (current === null) throw staleAttempt;
};

// A separate read before an evidence write cannot fence a concurrent retry or discard.
export const lockCurrent = async (tx: Prisma.TransactionClient, fence: Fence) => {
  fence.signal?.throwIfAborted();
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM capture WHERE id = ${fence.id}::uuid
      AND run_no = ${fence.runNo} AND attempt_token = ${fence.attemptToken}
      AND status IN ('acquiring', 'converting')
    FOR UPDATE
  `;
  fence.signal?.throwIfAborted();
  if (rows.length === 0) throw staleAttempt;
};

export const attemptState = (db: Database, fence: Fence): AttemptState => {
  const update = async (data: Prisma.CaptureUncheckedUpdateManyInput) => {
    fence.signal?.throwIfAborted();
    const { count } = await db.prisma.capture.updateMany({
      where: activeAttempt(fence),
      data: { ...data, updatedAt: new Date() },
    });
    return count > 0;
  };
  return {
    findDuplicate: (sourceUrlNorm) =>
      db.prisma.recipe.findFirst({
        where: { scope: "personal", deletedAt: null, sourceUrlNorm },
        select: { id: true, title: true },
      }),
    beginConversion: () => update({ status: CAPTURE_STATUSES.CONVERTING }),
    async needsInput({ reasonCode, errorMessage, duplicateRecipeId }) {
      await update({
        status: CAPTURE_STATUSES.NEEDS_INPUT,
        reasonCode,
        errorMessage,
        duplicateRecipeId: duplicateRecipeId ?? null,
      });
    },
    async saveDraft(draft) {
      await update({
        status: CAPTURE_STATUSES.DRAFT_READY,
        draftVersion: { increment: 1 },
        draftJson: draft,
        titleHint: draft.title,
        reasonCode: null,
        errorMessage: null,
      });
    },
    async fail(errorMessage) {
      await update({
        status: CAPTURE_STATUSES.FAILED,
        reasonCode: CAPTURE_REASON_CODES.EXTRACTION_FAILED,
        errorMessage,
      });
    },
  };
};

export const markCaptureDeadLetter = async (
  { db }: { db: Database },
  payload: CaptureJobPayload,
): Promise<void> => {
  await db.prisma.capture.updateMany({
    where: {
      id: payload.captureId,
      runNo: payload.runNo,
      status: { in: [CAPTURE_STATUSES.QUEUED, ...active] },
    },
    data: {
      status: CAPTURE_STATUSES.FAILED,
      attemptToken: { increment: 1 },
      reasonCode: CAPTURE_REASON_CODES.EXTRACTION_FAILED,
      errorMessage:
        "Recipe extraction failed after exhausting retries. Please retry or edit manually.",
      updatedAt: new Date(),
    },
  });
};
