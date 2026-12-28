import {
  type CaptureEvidenceItem,
  evidenceKindSchema,
  type getCaptureEvidence,
} from "@forkcast/core/contracts";
import type { AppDeps } from "../../../../../app/deps";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { captureNotFound } from "../../shared/capture-view";
import { findCaptureWithEvidence } from "./db-access";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const getCaptureEvidenceHandler =
  ({ db }: AppDeps): RouteHandler<typeof getCaptureEvidence> =>
  async (request) => {
    const row = await findCaptureWithEvidence(db, request.params.id);
    if (row === null) throw captureNotFound();

    const now = new Date();
    const items: CaptureEvidenceItem[] = row.evidence.map((ev) => {
      const refNotExpired = ev.expiresAt === null || ev.expiresAt > now;
      const assetValid =
        refNotExpired &&
        ev.asset !== null &&
        (ev.asset.expiresAt === null || ev.asset.expiresAt > now);
      return {
        id: ev.id,
        partKey: ev.partKey,
        ordinal: ev.ordinal,
        kind: evidenceKindSchema.parse(ev.kind),
        role: ev.role,
        textContent: ev.textContent,
        asset:
          assetValid && ev.asset !== null
            ? {
                id: ev.asset.id,
                mimeType: ev.asset.mimeType,
                bytes: ev.asset.bytes,
                width: ev.asset.width,
                height: ev.asset.height,
                durationMs: ev.asset.durationMs,
                thumbhash: ev.asset.thumbhash,
              }
            : null,
        meta: isRecord(ev.meta) ? ev.meta : null,
        inheritedFromId: ev.inheritedFromId,
        createdAt: ev.createdAt.toISOString(),
      };
    });

    return {
      captureId: row.id,
      items,
    };
  };
