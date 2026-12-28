import type { ZodType } from "zod";
import { errorEnvelopeSchema } from "./errors";

type RouteMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** `public` needs no credential. `session` is the web owner. `any` is session or device. */
export type RouteAuth = "public" | "session" | "any";

export type SuccessStatus = 200 | 201 | 202 | 204;

type RouteTransport = "json" | "multipart" | "binary";

export interface RouteInput {
  readonly method: RouteMethod;
  readonly path: string;
  readonly auth: RouteAuth;
  /** Defaults to 200. A 204 route declares `response: z.void()`. */
  readonly status?: SuccessStatus;
  /** Additional success statuses for endpoints with replay/idempotency semantics (e.g. 202 + 200). */
  readonly altStatuses?: readonly SuccessStatus[];
  /** Wire transport. Defaults to `"json"`. */
  readonly transport?: RouteTransport;
  readonly params?: ZodType;
  readonly query?: ZodType;
  readonly body?: ZodType;
  readonly response: ZodType;
}

const COMMON_ERROR_STATUSES = [400, 401, 403, 404, 409, 413, 422, 426, 429, 500, 503] as const;

const commonErrors = Object.fromEntries(
  COMMON_ERROR_STATUSES.map((status) => [status, errorEnvelopeSchema]),
) as Record<(typeof COMMON_ERROR_STATUSES)[number], typeof errorEnvelopeSchema>;

/** Declares a route once. Both the server and the client infer their types from it. */
export const defineRoute = <const D extends RouteInput>(definition: D) => {
  const primaryStatus = definition.status ?? 200;
  const successResponses: Record<number, ZodType> = { [primaryStatus]: definition.response };
  if (definition.altStatuses !== undefined) {
    for (const alt of definition.altStatuses) {
      successResponses[alt] = definition.response;
    }
  }
  return {
    ...definition,
    responses: { ...successResponses, ...commonErrors },
  };
};

export type RouteDefinition = ReturnType<typeof defineRoute>;
