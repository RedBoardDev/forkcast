import { z } from "zod";
import { listQuerySchema, pageSchema } from "./list";
import { defineRoute } from "./route";

const PLATFORMS = {
  IOS: "ios",
  ANDROID: "android",
  WEB: "web",
  OTHER: "other",
} as const;

export const platformSchema = z.enum(PLATFORMS);

export type Platform = z.infer<typeof platformSchema>;

export const deviceSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  platform: platformSchema,
  createdAt: z.iso.datetime(),
  lastSeenAt: z.iso.datetime().nullable(),
  /** True for the device that made the request. */
  isCurrent: z.boolean(),
});

export const listDevices = defineRoute({
  method: "GET",
  path: "/v1/devices",
  auth: "any",
  query: listQuerySchema,
  response: pageSchema(deviceSchema),
});

export const deleteDeviceSelf = defineRoute({
  method: "DELETE",
  path: "/v1/devices/self",
  auth: "any",
  status: 204,
  response: z.void(),
});
