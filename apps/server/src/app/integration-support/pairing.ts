import { pairingClaimResultSchema } from "@forkcast/core/contracts";
import type { FastifyInstance } from "fastify";
import { createPairingCode } from "../../modules/auth/exposed";
import { integrationDb } from "./database";

export const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

/** Pairs a device the way the app does: `forkcast pair`, then the claim route. */
export const pairDevice = async (app: FastifyInstance, deviceName = "Test phone") => {
  const { code } = await createPairingCode(integrationDb);
  const response = await app.inject({
    method: "POST",
    url: "/v1/pairing/claim",
    payload: { code, deviceName, platform: "ios" },
  });
  return pairingClaimResultSchema.parse(response.json());
};
