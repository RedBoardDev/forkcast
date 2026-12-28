import { getHealthLive, getHealthReady } from "@forkcast/core/contracts";
import type { AppModule } from "../../app/deps";
import { registerRoute } from "../../kit/routes/register-route";
import { getHealthLiveHandler } from "./routes/get-health-live/handler";
import { getHealthReadyHandler } from "./routes/get-health-ready/handler";

export const healthModule: AppModule = (app, deps) => {
  registerRoute(app, getHealthLive, getHealthLiveHandler);
  registerRoute(app, getHealthReady, getHealthReadyHandler(deps));
};
