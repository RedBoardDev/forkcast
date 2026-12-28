# Forkcast

Self-hosted, single-user cookbook: capture a recipe, keep it in a library, plan meals.
AGPL-3.0. Product intent is in `PRODUCT.md`. The build spec is
`docs/architecture/ARCHITECTURE.md`; its section 16 is the decision log.

## Layout

- `apps/server` (`@forkcast/server`): Fastify API, workers, CLI. Has its own `AGENTS.md`.
- `apps/client` (`@forkcast/client`): Expo SDK 58 universal app (Expo Router). See `apps/client/AGENTS.md`.
- `packages/core` (`@forkcast/core`): platform-neutral TypeScript with subpath exports
  `./contracts`, `./domain`, `./capture`. Exports point at TS source.
- `tooling/`: tsconfig presets and `guards/` (Vitest architecture checks).
- `deploy/`: compose files, `.env.example`, ops scripts. `docs/`: architecture, ADRs.
- `spikes/`: throwaway experiments. Never imported by product code, never linted.

## Commands

- `pnpm install`, then `pnpm check`: Biome, typecheck, knip, unit tests. Run it before a push.
- `pnpm format` applies Biome fixes. `pnpm build` builds through Turborepo.
- Use the installed Node from `.node-version` and the pnpm pinned in `package.json`.
  Do not rely on Corepack.
- Local runs stay scoped to the packages you changed
  (`pnpm --filter @forkcast/server test`). Full suites and integration tests run in CI.
- Never run two integration suites at once against the same test database.

## Rules

- One source per rule. If a rule exists in code (Biome, a guard), do not restate it here.
- A route is defined once, as a Zod definition in `@forkcast/core/contracts`, and sets `auth`.
  The server and the client both infer from it. No second schema, no generated client.
- Default deny: a route without `auth`, or a `public` route outside the allow-list in
  `apps/server/src/app/public-routes.ts`, fails boot.
- `@forkcast/core` imports no `node:`, `fastify`, Prisma, Expo or React Native API.
  `./domain` never imports `./capture`.
- Only `infra/config` reads env vars. Prefix: `FORKCAST_`. A secret also accepts `_FILE`.
- Factories, not classes (except `AppError`). No `!`, no `as any`, no `as unknown as`.
- Comments only for footguns, `TODO(issue)` and legal headers. No decision ids in code.
- Errors use the envelope `{code, message, requestId, details?}`. Messages are English.
- Enums are `as const` maps in `contracts`; in the database they are `text` plus `CHECK`.

## Repo hygiene

- This is a public repository. Never write an absolute home path, a real token, or the name
  of the private reference project in a tracked file. Call it "the reference architecture".
- Private material stays untracked: `docs/research/`, `autoresearch/`,
  `eval/corpus-private/`, `.env*`, `.private-names`.
- `.githooks/pre-commit` runs gitleaks and the private-path guard.
  `.githooks/pre-push` runs `pnpm check`. `pnpm install` points git at `.githooks`.
- Put the private names to block in `.private-names` (one per line) or in
  `FORKCAST_PRIVATE_NAMES` (comma list). CI reads the repository variable of that name.

## Dependencies and data

- Ask before adding or upgrading a dependency. Pin exact versions; shared pins go in the
  `catalog:` of `pnpm-workspace.yaml`. Use `expo install` for Expo packages.
- Prisma is pinned exactly. Constraints and indexes Prisma cannot express are hand-written
  in `migration.sql`. Migrations are forward-only and keep the previous image working.
- Never read `.env*` files with real values. Never run `prisma migrate` or seed commands
  against a database you did not create for the task.

## Decisions

- Decisions are logged in section 16 of the architecture doc. An ADR in `docs/adr/` is
  written only when a decision is reversed or deviates from `PRODUCT.md`.
- Feature specs live in `docs/features/<name>.md`. A `[NEEDS CLARIFICATION]` block stops
  the build until the owner answers.
- pnpm linker: `isolated` (Metro resolves `@forkcast/core` source with Expo's default
  monorepo config; `apps/client/metro.config.js` only wraps it with Uniwind).
  Fallback if Metro breaks: `nodeLinker: hoisted`.
- `expo-share-intent` carries a `pnpm patch` (`patches/`) that resolves the app group at
  runtime, because sideloaders rename it. Re-port it when upgrading that package.

## Verification

- Report what you ran and what it printed. Say so when a check was skipped.
- A guard is only trusted if it has a seeded violation that makes it fail.
