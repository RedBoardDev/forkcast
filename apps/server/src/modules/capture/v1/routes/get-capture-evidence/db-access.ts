import type { Prisma } from "../../../../../infra/db/generated/client";
import type { Database } from "../../../../../infra/db/port";
import { EVIDENCE_ORDER } from "../../shared/evidence-order";

const EVIDENCE_INCLUDE = {
  evidence: {
    orderBy: EVIDENCE_ORDER,
    include: {
      asset: {
        select: {
          id: true,
          mimeType: true,
          bytes: true,
          width: true,
          height: true,
          durationMs: true,
          thumbhash: true,
          expiresAt: true,
        },
      },
    },
  },
} satisfies Prisma.CaptureInclude;

export type CaptureWithEvidenceRow = Prisma.CaptureGetPayload<{
  include: typeof EVIDENCE_INCLUDE;
}>;

export const findCaptureWithEvidence = (
  db: Database,
  id: string,
): Promise<CaptureWithEvidenceRow | null> =>
  db.prisma.capture.findUnique({
    where: { id },
    include: EVIDENCE_INCLUDE,
  });
