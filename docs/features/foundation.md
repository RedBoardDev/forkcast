# Feature: foundation (step 2)

Status: approved by the owner on 2026-12-05. Replaces the capture-first "v0 thin slice" as
step 2: the base comes first (pairing, recipe format, database, library), capture follows.

## Goal

A paired phone lists and opens real recipes stored in Postgres, in the agreed visual
direction. Recipes come from a dev seed; capture and the editor come in later steps.

## Scope

### Part A. Pairing and device auth (§6.5)

- Tables `device` and `pairing_code` (§8.5).
- CLI `forkcast pair` prints the code and the `forkcast://pair?server=<publicUrl>&code=<code>`
  URL (terminal QR later). `forkcast devices list`, `forkcast devices revoke <id>`.
- `POST /v1/pairing/claim` (public, allow-listed, 5 per minute per IP) returns
  `{deviceId, token}`. Token: `fcd_` + 256 random bits, stored as SHA-256 only.
- The auth guard accepts `Authorization: Bearer fcd_…` for `any` routes, puts the principal
  in the request context, and updates `last_seen_at` (throttled).
- `GET /v1/devices` (caller flagged), `DELETE /v1/devices/self`.
- Integration test harness against a real Postgres (CI service, local `postgres-test`).

### Part B. Recipe format, catalog and library API (§8.2, §8.3, §8.8)

- Contracts in `@forkcast/core/contracts`: `recipe.ts` (Line, Group, Step, Recipe,
  RecipeWrite, RecipeView, RecipeSummary), `catalog.ts` (Unit, Ingredient), enums as
  `as const` maps.
- One migration with the full v1 catalog (`unit`, `unit_alias`, `ingredient`,
  `ingredient_category`, `ingredient_alias`, `ingredient_conversion`) and the recipe core
  (`recipe`, `recipe_ingredient_group`, `recipe_ingredient`, `recipe_step`). CHECKs, trigram
  and partial unique indexes by hand in `migration.sql`. Tags, collections, cook log, search
  and provenance come with the steps that use them.
- Seed: every unit (metric, US, FI), about 50 core ingredients with FR/EN names and
  conversions (v0 seed, reviewed by the owner), and a separate **dev-only** seed of about 10
  varied recipes (groups, ranges, "to taste", estimated quantities, optional lines, step
  durations).
- Routes: `GET /v1/recipes` (`sort=recent|title`, cursor, limit), `GET /v1/recipes/{id}`,
  `POST /v1/recipes`, `PATCH /v1/recipes/{id}` (with `version`), `DELETE /v1/recipes/{id}`
  (trash via `deleted_at`), `GET /v1/units`.
- Scaling lives in `@forkcast/core/domain` (pure, unit-tested): multiply ranges, keep null
  quantities, display rounding per unit.

### Part C. Client

- Pairing screen (paste URL and code; QR scan later), token in `expo-secure-store`.
- Typed fetch from the contracts, TanStack Query.
- Library (grid of recipe cards) and Recipe (servings stepper) screens, per
  `docs/design/visual-direction.md`, on HeroUI Native behind `src/ui` wrappers (ADR 0002).
- New client dependencies are approved by the owner before they are added.

## Out of scope

Capture, editor, search, tags, collections, cook log, images, web, Android checks.

## Done when

- (agent) Integration tests: claim with a valid, expired, reused and wrong code; a revoked
  token gets 401; every `any` route rejects a missing token; recipe CRUD round-trips the
  contract, PATCH with a stale `version` returns 409 `VERSION_CONFLICT`, DELETE hides the
  recipe from the list, cursor paging returns every recipe once.
- (agent) Migrations apply to an empty database; the seed loads twice without change; the
  schema-invariants test asserts the hand-written constraints.
- (agent) Scaling unit tests cover ranges, null quantities and rounding.
- (owner) On the iPhone: pair with `forkcast pair`, see the seeded library, open a recipe,
  change servings.
