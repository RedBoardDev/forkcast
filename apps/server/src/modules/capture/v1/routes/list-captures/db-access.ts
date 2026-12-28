import { isActionableCaptureStatus, isTerminalCaptureStatus } from "@forkcast/core/capture";
import { CAPTURE_STATUSES, type CaptureStatusFilter } from "@forkcast/core/contracts";
import type { Prisma } from "../../../../../infra/db/generated/client";
import type { Database } from "../../../../../infra/db/port";
import { CAPTURE_SUMMARY_SELECT, type CaptureSummaryRow } from "../../shared/capture-view";

interface CaptureListAfter {
  readonly updatedAt: Date;
  readonly id: string;
}

export interface FindCapturePageInput {
  readonly status?: CaptureStatusFilter | undefined;
  readonly actionableOnly?: boolean | undefined;
  readonly after?: CaptureListAfter | undefined;
  readonly take: number;
}

const OPEN_STATUSES = Object.values(CAPTURE_STATUSES).filter(
  (status) => !isTerminalCaptureStatus(status),
);
const ACTIONABLE_STATUSES = OPEN_STATUSES.filter(isActionableCaptureStatus);

export const findCapturePageWithActionableCount = async (
  db: Database,
  input: FindCapturePageInput,
): Promise<{ readonly rows: CaptureSummaryRow[]; readonly actionableCount: number }> => {
  const filters: Prisma.CaptureWhereInput[] = [];
  if (input.status === "open") {
    filters.push({ status: { in: OPEN_STATUSES } });
  } else if (input.status !== undefined && input.status !== "all") {
    filters.push({ status: input.status });
  }
  if (input.actionableOnly) {
    filters.push({ status: { in: ACTIONABLE_STATUSES } });
  }
  if (input.after !== undefined) {
    filters.push({
      OR: [
        { updatedAt: { lt: input.after.updatedAt } },
        { updatedAt: input.after.updatedAt, id: { lt: input.after.id } },
      ],
    });
  }

  const [rows, actionableCount] = await Promise.all([
    db.prisma.capture.findMany({
      ...(filters.length > 0 ? { where: { AND: filters } } : {}),
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: input.take,
      select: CAPTURE_SUMMARY_SELECT,
    }),
    db.prisma.capture.count({
      where: { status: { in: ACTIONABLE_STATUSES } },
    }),
  ]);

  return { rows, actionableCount };
};
