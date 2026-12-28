import type { listCaptures } from "@forkcast/core/contracts";
import { z } from "zod";
import type { AppDeps } from "../../../../../app/deps";
import { decodeCursor, encodeCursor } from "../../../../../kit/pagination/cursor";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { toCaptureSummary } from "../../shared/capture-view";
import { findCapturePageWithActionableCount } from "./db-access";

const captureCursorSchema = z.object({
  updatedAt: z.iso.datetime(),
  id: z.uuid(),
});

export const listCapturesHandler =
  ({ db }: AppDeps): RouteHandler<typeof listCaptures> =>
  async (request) => {
    const { cursor, limit, status, actionableOnly } = request.query;
    const afterKey = cursor === undefined ? undefined : decodeCursor(cursor, captureCursorSchema);
    const after =
      afterKey === undefined
        ? undefined
        : { updatedAt: new Date(afterKey.updatedAt), id: afterKey.id };

    const { rows, actionableCount } = await findCapturePageWithActionableCount(db, {
      status,
      actionableOnly,
      after,
      take: limit + 1,
    });

    const page = rows.slice(0, limit);
    const last = page.at(-1);
    const nextCursor =
      rows.length > limit && last !== undefined
        ? encodeCursor({ updatedAt: last.updatedAt.toISOString(), id: last.id })
        : null;

    return {
      items: page.map(toCaptureSummary),
      nextCursor,
      actionableCount,
    };
  };
