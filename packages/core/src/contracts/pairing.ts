import { z } from "zod";
import { platformSchema } from "./devices";
import { defineRoute } from "./route";

export const pairingClaimSchema = z.object({
  code: z.string().trim().min(1).max(32),
  deviceName: z.string().trim().min(1).max(100),
  platform: platformSchema,
});

export const pairingClaimResultSchema = z.object({
  deviceId: z.uuid(),
  /** Shown once. The server keeps only its SHA-256. */
  token: z.string(),
});

export const postPairingClaim = defineRoute({
  method: "POST",
  path: "/v1/pairing/claim",
  auth: "public",
  status: 201,
  body: pairingClaimSchema,
  response: pairingClaimResultSchema,
});
