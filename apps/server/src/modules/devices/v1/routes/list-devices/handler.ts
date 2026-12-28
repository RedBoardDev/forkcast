import { type listDevices, platformSchema } from "@forkcast/core/contracts";
import { z } from "zod";
import type { AppDeps } from "../../../../../app/deps";
import { decodeCursor, encodeCursor } from "../../../../../kit/pagination/cursor";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { requireDeviceId } from "../../../../../lib/auth/require-device";
import { findActiveDevices } from "./db-access";

const cursorSchema = z.object({ id: z.uuid() });

export const listDevicesHandler =
  ({ db }: AppDeps): RouteHandler<typeof listDevices> =>
  async (request) => {
    const callerId = requireDeviceId(request);
    const { cursor, limit } = request.query;
    const rows = await findActiveDevices(db, {
      afterId: cursor === undefined ? undefined : decodeCursor(cursor, cursorSchema).id,
      take: limit + 1,
    });
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      items: page.map((device) => ({
        id: device.id,
        name: device.name,
        platform: platformSchema.parse(device.platform),
        createdAt: device.createdAt.toISOString(),
        lastSeenAt: device.lastSeenAt?.toISOString() ?? null,
        isCurrent: device.id === callerId,
      })),
      nextCursor: rows.length > limit && last !== undefined ? encodeCursor({ id: last.id }) : null,
    };
  };
