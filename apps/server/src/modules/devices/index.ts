import { deleteDeviceSelf, listDevices } from "@forkcast/core/contracts";
import type { AppModule } from "../../app/deps";
import { registerRoute } from "../../kit/routes/register-route";
import { deleteDeviceSelfHandler } from "./v1/routes/delete-device-self/handler";
import { listDevicesHandler } from "./v1/routes/list-devices/handler";

export const devicesModule: AppModule = (app, deps) => {
  registerRoute(app, listDevices, listDevicesHandler(deps));
  registerRoute(app, deleteDeviceSelf, deleteDeviceSelfHandler(deps));
};
