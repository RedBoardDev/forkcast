import { webApp } from "@forkcast/core/contracts";

/** The only routes that may declare `auth: "public"`. Keys are `<METHOD> <path>`. */
export const PUBLIC_ROUTES: ReadonlySet<string> = new Set([
  `${webApp.method} ${webApp.path}`,
  "GET /v1/meta",
  "POST /v1/pairing/claim",
  "GET /health/live",
  "GET /health/ready",
]);
