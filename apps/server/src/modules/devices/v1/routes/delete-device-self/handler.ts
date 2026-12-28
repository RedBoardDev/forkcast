import type { deleteDeviceSelf } from "@forkcast/core/contracts";
import type { AppDeps } from "../../../../../app/deps";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { requireDeviceId } from "../../../../../lib/auth/require-device";
import { revokeDevice } from "./db-access";

export const deleteDeviceSelfHandler =
  ({ db }: AppDeps): RouteHandler<typeof deleteDeviceSelf> =>
  async (request) => {
    await revokeDevice(db, requireDeviceId(request), new Date());
  };
