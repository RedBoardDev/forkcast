import { CAPTURE_STATUSES, ERROR_CODES } from "@forkcast/core/contracts";
import type { Database } from "../../../../../infra/db/port";
import { AppError } from "../../../../../kit/errors/app-error";
import { captureNotFound } from "../../shared/capture-view";

export const discardCaptureInTx = (db: Database, id: string): Promise<void> =>
  db.prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string; status: string }[]>`
      SELECT "id", "status"
      FROM "capture"
      WHERE "id" = ${id}::uuid
      FOR UPDATE
    `;
    const row = locked[0];
    if (row === undefined) throw captureNotFound();
    if (row.status === CAPTURE_STATUSES.DISCARDED) return;
    if (row.status === CAPTURE_STATUSES.COMMITTED) {
      throw new AppError({
        code: ERROR_CODES.INVALID_TRANSITION,
        status: 409,
        message: "Cannot discard an already committed capture",
      });
    }

    // Increment attemptToken so any in-flight worker is immediately fenced out.
    await tx.capture.update({
      where: { id: row.id },
      data: {
        status: CAPTURE_STATUSES.DISCARDED,
        attemptToken: { increment: 1 },
        updatedAt: new Date(),
      },
    });
  });
