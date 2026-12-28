import { z } from "zod";
import { defineRoute } from "./route";

export const liveSchema = z.object({ status: z.literal("ok") });

export const readySchema = z.object({
  status: z.literal("ok"),
  checks: z.object({ database: z.literal("ok") }),
});

export const getHealthLive = defineRoute({
  method: "GET",
  path: "/health/live",
  auth: "public",
  response: liveSchema,
});

export const getHealthReady = defineRoute({
  method: "GET",
  path: "/health/ready",
  auth: "public",
  response: readySchema,
});
