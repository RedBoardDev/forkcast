import { getMeta } from "@forkcast/core/contracts";
import type { AppModule } from "../../app/deps";
import { registerRoute } from "../../kit/routes/register-route";
import { getMetaHandler } from "./v1/routes/get-meta/handler";

export const metaModule: AppModule = (app, deps) => {
  registerRoute(app, getMeta, getMetaHandler(deps));
};
