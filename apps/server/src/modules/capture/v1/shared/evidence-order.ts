import type { Prisma } from "../../../../infra/db/generated/client";

// A single upload can insert several kinds at the same ordinal and timestamp.
export const EVIDENCE_ORDER = [
  { ordinal: "asc" },
  { createdAt: "asc" },
  { id: "asc" },
] satisfies Prisma.CaptureEvidenceOrderByWithRelationInput[];
