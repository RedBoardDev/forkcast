import { evidenceKindSchema } from "@forkcast/core/contracts";
import type { Database } from "../../../../../infra/db/port";
import type { Evidence, EvidenceDraft } from "../../domain/evidence";
import { EVIDENCE_ORDER } from "../../shared/evidence-order";
import { type Fence, lockCurrent } from "./attempt";

export const loadEvidence = async (db: Database, id: string): Promise<Evidence[]> => {
  const rows = await db.prisma.captureEvidence.findMany({
    where: { captureId: id },
    orderBy: EVIDENCE_ORDER,
    select: {
      id: true,
      partKey: true,
      ordinal: true,
      kind: true,
      textContent: true,
      meta: true,
      inheritedFromId: true,
      expiresAt: true,
      asset: {
        select: {
          id: true,
          storageKey: true,
          mimeType: true,
          width: true,
          height: true,
          thumbhash: true,
        },
      },
    },
  });
  return rows.map((row) => ({ ...row, kind: evidenceKindSchema.parse(row.kind) }));
};

export const saveEvidence = async (
  db: Database,
  fence: Fence,
  rows: readonly EvidenceDraft[],
  titleHint?: string | null,
) => {
  if (!rows.length && !titleHint) return;
  await db.prisma.$transaction(async (tx) => {
    await lockCurrent(tx, fence);
    if (titleHint) {
      await tx.capture.updateMany({
        where: { id: fence.id, titleHint: null },
        data: { titleHint, updatedAt: new Date() },
      });
    }
    for (const draft of rows) {
      const { partKey, ordinal, kind } = draft;
      await tx.captureEvidence.upsert({
        where: { captureId_partKey_ordinal_kind: { captureId: fence.id, partKey, ordinal, kind } },
        update: { textContent: draft.textContent, ...(draft.meta ? { meta: draft.meta } : {}) },
        create: { captureId: fence.id, ...draft },
      });
    }
    fence.signal?.throwIfAborted();
  });
};
