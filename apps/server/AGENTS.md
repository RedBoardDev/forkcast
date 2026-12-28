# apps/server

Fastify API, job workers and CLI. Read the root `AGENTS.md` first; this file adds the server rules.

- Layout: `src/app` (boot), `src/kit` (errors, route registration), `src/infra` (config, db,
  adapters), `src/lib`, `src/modules/<entity>`. One folder per route:
  `v1/routes/<verb>-<resource>/{handler.ts, db-access.ts}` plus its test.
- A route's schema is its definition in `@forkcast/core/contracts`. Never declare a second schema.
  Every definition sets `auth`. A `public` route must also be in `src/app/public-routes.ts`.
- Only `infra/config` turns env vars into config, and only `src/server.ts` hands it
  `process.env`. Every variable has the `FORKCAST_` prefix.
- A `db-access.ts` holds one Prisma call or one transaction. No repository layer.
- Other modules import a module only through its `exposed.ts`.
- Errors: throw `AppError` with a code from `@forkcast/core/contracts`. The error handler
  renders the envelope. Never build an error body by hand.
- Prisma is pinned exactly. Schema files live in `database/prisma/schemas`. Constraints and
  indexes Prisma cannot express go by hand into the migration SQL.
- Do not run `prisma migrate` or seed commands against a database you did not create for the task.
- Local checks: `pnpm --filter @forkcast/server typecheck test`. Integration tests run in CI.
