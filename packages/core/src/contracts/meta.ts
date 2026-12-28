import { z } from "zod";
import { defineRoute } from "./route";

/** Integer feature level. Increment it with each additive feature a client may detect. */
export const API_VERSION = 2;

export const metaSchema = z.object({
  instanceId: z.string(),
  instanceName: z.string(),
  publicUrl: z.string(),
  serverVersion: z.string(),
  apiVersion: z.number().int(),
  minClientVersion: z.string(),
  limits: z.object({ maxUploadMb: z.number().int() }),
  capabilities: z
    .object({
      recipeAi: z.boolean(),
      voice: z.boolean(),
      video: z.boolean(),
      maxImages: z.number().int().positive().nullable(),
    })
    .optional(),
});

export type Meta = z.infer<typeof metaSchema>;

export const getMeta = defineRoute({
  method: "GET",
  path: "/v1/meta",
  auth: "public",
  response: metaSchema,
});
