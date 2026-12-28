import { postPairingClaim } from "@forkcast/core/contracts";
import type { AppModule } from "../../app/deps";
import { registerRoute } from "../../kit/routes/register-route";
import { postPairingClaimHandler } from "./v1/routes/post-pairing-claim/handler";

export const authModule: AppModule = (app, deps) => {
  registerRoute(app, postPairingClaim, postPairingClaimHandler(deps), {
    rateLimit: { max: 5, timeWindow: "1 minute" },
  });
};
