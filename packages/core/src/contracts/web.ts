import { z } from "zod";
import { defineRoute } from "./route";

export const webApp = defineRoute({
  method: "GET",
  path: "/*",
  auth: "public",
  transport: "binary",
  params: z.object({ "*": z.string() }),
  response: z.unknown(),
});
