import multipart from "@fastify/multipart";
import { globalSearch, scanFridge, searchPantry } from "@forkcast/core/contracts";
import type { AppModule } from "../../app/deps";
import type { FridgeVisionPort } from "../../infra/adapters/ai/port";
import { registerRoute } from "../../kit/routes/register-route";
import { globalSearchHandler } from "./v1/routes/global-search/handler";
import { scanFridgeHandler } from "./v1/routes/scan-fridge/handler";
import { searchPantryHandler } from "./v1/routes/search-pantry/handler";

export const createSearchModule =
  (vision: FridgeVisionPort): AppModule =>
  async (app, deps) => {
    await app.register(multipart, {
      limits: {
        files: 1,
        fields: 0,
        fileSize: Math.min(12, deps.config.maxUploadMb) * 1024 * 1024,
      },
    });
    registerRoute(app, globalSearch, globalSearchHandler(deps));
    registerRoute(app, scanFridge, scanFridgeHandler(deps, vision), {
      rateLimit: { max: 6, timeWindow: "1 minute" },
    });
    registerRoute(app, searchPantry, searchPantryHandler(deps), {
      rateLimit: { max: 45, timeWindow: "1 minute" },
    });
  };
