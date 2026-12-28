import type { Readable } from "node:stream";
import type { RouteDefinition, SuccessStatus } from "@forkcast/core/contracts";
import type { FastifyContextConfig, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import type { ZodType, z } from "zod";

type Parsed<S> = S extends ZodType ? z.output<S> : unknown;

type RouteRequest<D extends RouteDefinition> = FastifyRequest<{
  Params: Parsed<D["params"]>;
  Querystring: Parsed<D["query"]>;
  Body: Parsed<D["body"]>;
}>;

type PrimaryStatus<D extends RouteDefinition> = D["status"] extends SuccessStatus
  ? D["status"]
  : 200;

type AltStatus<D extends RouteDefinition> = D["altStatuses"] extends readonly (infer S)[]
  ? S extends SuccessStatus
    ? S
    : never
  : never;

type AllowedStatus<D extends RouteDefinition> = PrimaryStatus<D> | AltStatus<D>;

interface MultiStatusResult<S extends SuccessStatus, Body> {
  readonly status: S;
  readonly body: Body;
}

interface BinaryRouteResult {
  readonly status?: 200 | 206 | 304;
  readonly contentType: string;
  readonly contentLength?: number;
  readonly etag?: string;
  readonly cacheControl?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body: Readable | Buffer | null;
}

type RouteReturn<D extends RouteDefinition> = D["transport"] extends "binary"
  ? BinaryRouteResult
  : D["altStatuses"] extends readonly SuccessStatus[]
    ? MultiStatusResult<AllowedStatus<D>, z.input<D["response"]>>
    : z.input<D["response"]>;

export type RouteHandler<D extends RouteDefinition> = (
  request: RouteRequest<D>,
) => Promise<RouteReturn<D>>;

/** Server-side route settings that do not belong in the shared contract. */
export type RouteOptions = Pick<FastifyContextConfig, "rateLimit">;

const isMultiStatusResult = (value: unknown): value is MultiStatusResult<SuccessStatus, unknown> =>
  typeof value === "object" &&
  value !== null &&
  "status" in value &&
  "body" in value &&
  typeof (value as { status?: unknown }).status === "number";

const sendBinary = (reply: FastifyReply, binary: BinaryRouteResult): FastifyReply => {
  reply.header("X-Content-Type-Options", "nosniff");
  reply.header("Content-Type", binary.contentType);
  if (binary.contentLength !== undefined) {
    reply.header("Content-Length", String(binary.contentLength));
  }
  if (binary.etag !== undefined) reply.header("ETag", binary.etag);
  reply.header("Cache-Control", binary.cacheControl ?? "private, max-age=3600");
  if (binary.headers !== undefined) {
    for (const [name, value] of Object.entries(binary.headers)) {
      reply.header(name, value);
    }
  }
  const status = binary.status ?? 200;
  if (status === 304 || binary.body === null) return reply.status(status).send();
  return reply.status(status).send(binary.body);
};

/** Registers a route from its definition in `@forkcast/core/contracts`. */
export const registerRoute = <D extends RouteDefinition>(
  app: FastifyInstance,
  definition: D,
  handler: RouteHandler<D>,
  options: RouteOptions = {},
): void => {
  const isMultipart = definition.transport === "multipart";
  const isBinary = definition.transport === "binary";

  if (isBinary) {
    const errorResponses = Object.fromEntries(
      Object.entries(definition.responses).filter(([status]) => Number(status) >= 400),
    );
    app.route({
      method: definition.method,
      url: definition.path,
      config: { ...options, auth: definition.auth },
      schema: {
        ...(definition.params ? { params: definition.params } : {}),
        ...(definition.query ? { querystring: definition.query } : {}),
        response: errorResponses,
      },
      handler: async (request, reply) => {
        const result = (await handler(request as RouteRequest<D>)) as BinaryRouteResult;
        return sendBinary(reply, result);
      },
    });
    return;
  }

  app.withTypeProvider<ZodTypeProvider>().route({
    method: definition.method,
    url: definition.path,
    config: { ...options, auth: definition.auth },
    schema: {
      ...(definition.params ? { params: definition.params } : {}),
      ...(definition.query ? { querystring: definition.query } : {}),
      ...(!isMultipart && definition.body ? { body: definition.body } : {}),
      response: definition.responses,
    },
    handler: async (request, reply) => {
      // The schemas above validated the request; TypeScript cannot follow the generic `D`.
      const result = await handler(request as RouteRequest<D>);

      if (definition.altStatuses !== undefined && isMultiStatusResult(result)) {
        if (result.status === 204) return reply.noContent();
        if (result.status === 202) return reply.accepted(result.body);
        if (result.status === 201) return reply.created(result.body);
        return reply.ok(result.body);
      }

      if (definition.status === 204) return reply.noContent();
      if (definition.status === 202) return reply.accepted(result);
      if (definition.status === 201) return reply.created(result);
      return reply.ok(result);
    },
  });
};
