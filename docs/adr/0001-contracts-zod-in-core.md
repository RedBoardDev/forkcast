# 0001. Route contracts are Zod definitions in `@forkcast/core`

- Status: accepted (2026-12-05, open decision 19)
- Deviates from: the author's private reference architecture

## Context

The reference architecture generates its API client through a chain: Zod schemas, a committed
OpenAPI file, `openapi-typescript`, `openapi-fetch`, and a freshness gate in CI. That chain
serves several client audiences.

Forkcast has one server, one client, and one repository, both in TypeScript. A generated
chain would add a codegen step, generated files that conflict in merges, and a tool
(`openapi-typescript` 7.13) whose peer range stops at TypeScript 5 while Forkcast pins
TypeScript 6.

## Decision

- Each route is defined once in `@forkcast/core/contracts` as
  `{method, path, auth, params, query, body, response}` with Zod 4 schemas.
- The server registers every route from its definition through `fastify-type-provider-zod`.
  The client infers params, bodies and responses with `z.infer` from the same definitions.
- OpenAPI is emitted at build time with `@fastify/swagger` as published documentation only.
  It is not committed and has no freshness gate.
- Request objects strip unknown keys. `z.strictObject` is banned for requests, so a newer
  client's extra field never causes a 400.

## Consequences

- No codegen, no generated files, one definition per route.
- The contract is coupled to Zod. An external client written in another language works from
  the emitted OpenAPI document, not from generated code in this repository.
- If a second client audience appears, this decision is revisited and the OpenAPI document
  becomes the committed source of truth.
