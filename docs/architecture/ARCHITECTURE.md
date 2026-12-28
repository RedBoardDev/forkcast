# Forkcast architecture

> Updated 2026-12-28. This specification includes implementation details,
> proposed features and the original review history. [PRODUCT.md](../../PRODUCT.md)
> sets product direction. For current operations see [self-hosting](../self-hosting.md)
> and [AI and speech](../ai.md). Section 16 records decisions and superseded proposals.
>
> Markers: *(verify)* means the claim is not yet confirmed against primary docs or a test.
> *(inference)* means the claim is judgment. Versions come from registry checks on
> 2026-12-05. Pin exact versions at install time and never install from a `latest` tag:
> Prisma's `latest` points to an 8.0 RC and TypeScript's `latest` to 7.0.
>
> Backend patterns follow the author's reference architecture, **reimplemented from
> their description, never copied**. No reference code, file text or private path may enter
> this repo (§14, repo hygiene).

---

## 1. Context and goals

Forkcast is a self-hosted, single-user cookbook. Capture takes seconds, the library is put
to work, and later versions plan meals and shopping. The canonical ingredient catalog is
the core entity. See PRODUCT.md §1-§4.

| v1 goal | Architectural consequence |
|---|---|
| Capture from text, prompt, voice, image, website and Instagram in seconds | Native share extension, an offline outbox on the phone, an idempotent capture API (§9.8), and an async pipeline built from capture sources (§9.2) |
| The user reviews the result in an editor, then taps "Create" | The draft lives on the capture. A recipe row exists only after commit |
| Normalized ingredients from day one | Catalog tables, units, conversions and aliases are in the first migration. Every recipe line keeps its raw text and links to the catalog when it can |
| Provenance kept with each recipe (PRODUCT §4.1) | Original text, caption, transcript or source image is copied to `recipe_provenance` at commit and lives as long as the recipe |
| Trivial self-hosting on unknown hardware | One app image on Postgres only. Heavy work runs through cloud APIs or optional local services, chosen by config |
| iPhone without a paid Apple account | Unsigned IPA, an AltStore/SideStore source, device pairing |

The first deliverable is a **v0 thin slice** (§15): iPhone share to saved recipe, end to
end, before the rest of v1 is built.

## 2. Principles and constraints

| Principle or constraint | Consequence |
|---|---|
| Capture in seconds, refine later | The phone never waits for AI. The share flow ends when the outbox has the capture |
| One generic capture engine **[decided]** | A new source means one new source folder (§9.2) and one registry line. Conversion code does not change |
| Smart ≠ all-LLM | Deterministic code runs first (JSON-LD, rules parser, alias match). The LLM fills only the gaps, and guardrails check its output |
| Missing data is estimated and flagged **[decided]** | Each line has `qtyOrigin: source / estimated / unspecified`. Code downgrades a quantity marked `source` when the evidence does not contain it |
| Single user, single household per instance **[decided]** | Auth is one owner plus device tokens. No tenancy, roles or scopes |
| Postgres is the only stateful service | No Redis. The queue, sessions, rate limits and locks use Postgres or process memory |
| Hosting target undecided **[decided: portable]** | The floor is a Raspberry Pi (arm64). Multi-arch images. Every heavy job sits behind a port with three modes: cloud, local HTTP service, or off |
| Free Apple ID: 3 active apps (the store app counts), 10 App IDs per 7 days, no push | Exactly one extension target. Local notifications only. No widgets and no Live Activities (§12) |
| Privacy: deny by default | The viewer's identity never leaves the phone or persists. The phone fetches cookie-less and sends only distilled fields, never HTML. A scrubber runs before page-derived text persists (§9.7). No telemetry leaves the instance |
| Owner-controlled AI | Choose independent model and speech providers or leave both off (§10). |
| FR and EN UI **[decided]** | i18n lives on the client. The server returns error codes and English messages |
| Built with agents | One shared contracts package, architecture guards written as tests, one check command, short layered instructions |
| Licensing | Reference patterns are reimplemented. Catalog seed data ships with its own NOTICE |

## 3. System overview

```text
   Native app                 Browser
   SecureStore                Browser storage
        |                            |
        +------- device token -------+
                      |
        localhost or HTTPS proxy
                      |
       +--------------v------------------+
       | Forkcast runtime               |
       | Fastify API + Expo web export  |
       | Capture workers + CLI          |
       +-----+-----------+-----------+--+
             |           |           |
        PostgreSQL    Media       Adapters
        + pg-boss     volume      Pages and stores
             ^                    Optional speech and AI
             |
       One-shot migrator
       Schema, catalog, search index
```

The CLI issues pairing codes. Browser and native clients use the same device
authentication and API. The web bundle is public and the cookbook remains
protected. Compose binds the runtime to loopback by default. See §11 for
the installation and backup boundaries.

## 4. Monorepo layout and tooling

```text
forkcast/
├── apps/
│   ├── server/        @forkcast/server  Fastify API + job workers + CLI + serves the web build
│   │   ├── src/       (see §6.2)
│   │   └── database/  prisma.config.ts, prisma/schemas/*.prisma, migrations/, data-migrations/,
│   │                  seed/ (catalog JSONL + NOTICE)
│   └── client/        @forkcast/client  Expo SDK 58 universal; CNG, ios/ android/ gitignored
├── packages/
│   └── core/          @forkcast/core  platform-neutral TS, one package with subpath exports:
│                        ./contracts  Zod 4 route definitions, canonical recipe, capture meta,
│                                     error envelope, enum maps, capture transition table
│                        ./domain     units, quantity + ingredient-line rules parser, scaling,
│                                     name normalisation, timer math
│                        ./capture    URL normalisers, page distiller, JSON-LD mapper,
│                                     sufficiency heuristic, guardrails, privacy scrubber
├── tooling/           tsconfig presets (strict, noUncheckedIndexedAccess,
│                      exactOptionalPropertyTypes, verbatimModuleSyntax); guards/ (Vitest specs)
├── eval/              evaluation reports and optional private fixtures (gitignored)
├── deploy/            compose.yaml, compose.dev.yaml, .env.example, scripts/init-env.sh
├── forkcast           POSIX helper for setup, pairing, status, backup and stop
├── docs/              README.md, self-hosting.md, ai.md, architecture/, adr/, features/
└── AGENTS.md, CLAUDE.md (one line: @AGENTS.md)
```

Split `core` into separate packages only when an import boundary actually hurts. Subpath
exports plus a guard (`./domain` never imports `./capture`) keep the boundaries until then.

| Concern | Choice | Notes |
|---|---|---|
| Package manager | **pnpm 12** workspaces, `packageManager` pinned, `save-exact`, `catalog:` for shared pins | Expo supports pnpm isolated installs, with `nodeLinker: hoisted` as the documented fallback. The skeleton step decides (Metro resolving `@forkcast/core` source) |
| Runtime | Node **26 LTS** ("Lithium", 26.14.0 on 2026-11-30), single `.node-version` | Engines checked 2026-12-05: Prisma 7.10 (`>=24`), Prisma 8 RC (`>=26`), Vitest (`>=26`), Expo 58 (`^26`), pg-boss 12 (`>=22.12`) all accept it. Do not rely on Corepack *(verify)* |
| TypeScript | **6.0.x exact** everywhere | TS 7.0 has no programmatic API until 7.1. Write tsconfigs that also pass TS 7: explicit `types`, no `baseUrl` |
| Package resolution | `@forkcast/core` exports point to TS source. The server bundle (tsdown or esbuild) inlines it. No project references, no custom export condition | `tsc --noEmit` per workspace |
| Task runner | Turborepo 2 (`typecheck`, `test`, `build`), `--affected`, local cache only | |
| Lint and format | Biome 2, `noRestrictedImports` for boundaries | Biome and knip run from the root |
| Dead code | Knip checks full and production graphs | Report unused files, dependencies and exports across the workspace, including core subpaths |
| Secrets and private paths | gitleaks plus a guard test that fails on absolute home paths and the reference project's name in tracked files, on pre-commit and in CI | §14 |

## 5. Languages per component

| Component | Language | Notes |
|---|---|---|
| Server: API, workers, adapters, capture pipeline, CLI | TypeScript (Node 26) | No Python library is needed in v1 |
| Client (iOS, Android, web) | TypeScript (Expo / React Native) | Shares `@forkcast/core` with the server |
| Shared package | TypeScript, platform-neutral (no `node:`, `fastify` or `react-native` imports) | Guard-enforced |
| Local transcription | No custom code: an off-the-shelf server that speaks the OpenAI `/v1/audio/transcriptions` contract (faster-whisper or whisper.cpp based) | Same TS adapter with a different `baseURL`. Image to be chosen *(verify)* |
| Media processing | `ffmpeg` (spawned with an argument array, no shell), `sharp` | Audio extraction from screen recordings, thumbnails |
| Video download (v1.1) | The standalone `yt-dlp` binary, spawned from the main image like ffmpeg, kept in a volume and updated with `yt-dlp -U` | Check that musl and aarch64 builds exist before relying on it on Alpine *(verify)*. Add a Python service only when a local-model need appears |
| Constraints and search | SQL in migrations (CHECK, GIN, trigram, text-search configs) | Prisma cannot express them (§8.1) |
| Ops scripts | POSIX shell | Setup and backup, with a documented restore procedure |

## 6. Backend (Fastify)

### 6.1 Process model and boot

| Item | Choice |
|---|---|
| Entry | `src/server.ts` reads `FORKCAST_ROLE=all\|api\|worker` (default `all`). `src/cli.ts` holds the admin commands |
| Default deployment | **One container, role `all`**: API, pg-boss workers, cron and the static web in one process. Smallest footprint on a Raspberry Pi; the in-memory rate limiter needs one process |
| Split | `api` and `worker` roles exist for a larger host. More than one `api` process makes the rate limiter per-process |
| Plugin order (`src/app/build-app.ts`) | env → error handler → helmet → rate limit → request context (ALS) → replies → auth guard → modules[] → health → static web (if built) |
| Shutdown | Graceful drain: stop taking jobs, finish in-flight work up to `stop_grace_period` (60 s), close the pool |
| Boot policy | Fail fast on a missing dependency or an invalid config. Compose healthchecks handle ordering |
| CLI | `forkcast pair`, `devices list`, `devices revoke <id>`, `catalog seed`, `search reindex`, `capture gc` and development fixtures. Run from the deployment directory with `docker compose exec forkcast forkcast <cmd>`. |

### 6.2 Slices and layering

```text
apps/server/src/
├── server.ts, cli.ts
├── app/                build-app.ts, serve.ts
├── kit/                errors/, routes/ (register from core route definitions), parse-query/
├── infra/
│   ├── config/         Zod env fragments, parseEnv (only reader of process.env)
│   ├── db/             Prisma client + extensions (error mapping, pagination)
│   ├── ai-models/      model registry
│   └── adapters/<x>/   port.ts, index.ts (factory from env), <impl>.adapter.ts
│                       x ∈ ai, transcription, storage, page-fetch, job-queue
├── lib/                auth/, jobs/, request-context/
└── modules/<entity>/
    ├── index.ts        register v1 routes under /v1
    ├── exposed.ts      only import surface for other modules
    └── v1/
        ├── domain/     rules + facade (index.ts)
        ├── routes/<route>/{handler.ts, db-access.ts, route.integration.test.ts}
        ├── worker/     acquisition, conversion, provider calls and persistence
        └── sources/<source>/acquire.ts              (capture module only)
```

| Rule | Enforcement |
|---|---|
| One folder per route: `handler`, `db-access`, test. The route's schema is its definition in `@forkcast/core/contracts` | Template module + review |
| Route folders are named `<verb>-<resource>` in kebab-case: `put-capture`, `get-capture`, `list-captures`, `post-capture-commit`, `list-recipes` | `new-route` skill + review |
| "Adapter" means an infra port implementation (`infra/adapters/<x>/`) only. Capture input handlers are **sources** (`modules/capture/v1/sources/<source>/`) | Folder names + guard keyed on `infra/adapters` |
| No repository layer. A `db-access.ts` holds one Prisma call or one transaction | Review, module-auditor |
| Cross-module imports only through `exposed.ts` | Biome `noRestrictedImports` |
| The catalog is exposed as a small facade (`resolveIngredient`, `matchLines`, `convert`) | `exposed.ts` |
| Provider SDKs (AI, S3) only under `infra/adapters/` | `tooling/guards` spec |
| Factories, not classes (except `AppError`). No `!`, `as any` or `as unknown as` | Biome |
| Replies: `reply.ok/created/accepted/noContent` | Plugin |

v1 modules: `meta`, `auth`, `devices`, `capture`, `recipes`, `catalog`, `library` (tags,
collections, cook log), `assets`, `settings`, `health`. v2: `planner`,
`shopping`, `pantry`. v3: `stores`.

### 6.3 Contracts and validation

Both ends are TypeScript in one repo, so the API is defined once in Zod and both sides infer
from it. This deviates from the reference architecture, whose generated-client chain serves several audiences
(open decision 19; an ADR records the outcome).

| Item | Choice |
|---|---|
| Source of truth | Route definitions in `@forkcast/core/contracts`: `{method, path, auth, params, query, body, response}` with Zod 4 schemas. Fastify registers each route from its definition through `fastify-type-provider-zod` 7 (validator and serializer) |
| Client | A small typed fetch in `apps/client/src/lib/api` infers params, bodies and responses with `z.infer` from the same definitions. TanStack Query uses per-feature `queryOptions` factories. No codegen, no generated files |
| Request strictness | Request objects strip unknown keys (default `z.object`). `z.strictObject` is banned for requests (guard), so a newer client's extra field never causes a 400 |
| Response enums | Open on the client: an `openEnum()` helper maps unknown values to `'unknown'`, and UI switches over server enums need a default branch. An old sideloaded app survives a new `status` or `error_code` |
| JSON Schema | Emitted from `contracts` (Zod 4 native conversion) for LLM structured output. The LLM schema is a projection of the canonical recipe (§8.8), so a recipe has one definition |
| Lists | Every list route returns `{items, nextCursor}` with an opaque keyset cursor and `limit` (default 30, max 100) |
| OpenAPI | Emitted at build time with `@fastify/swagger` as published docs. Not committed, no freshness gate |
| Common errors | Declared once per route definition helper: 400/401/403/404/409/413/422/426/429/500 |
| Multipart | Zod cannot validate a streamed body. The `meta` part is parsed with the `contracts` schema in the handler. A contract test sends real multipart bodies |
| Enums | `as const` maps in `contracts`. In the DB: `text` + `CHECK` (§8.1) |
| Versioning | Path prefix `/v1`, additive changes only. CI generates the base and head specs and runs oasdiff **warn-only** until a tagged 1.0 that invites external self-hosters |
| Frozen capture contract | `PUT /v1/captures/{id}` (wire contract §9.8) is frozen within `/v1` from the **first tagged IPA**; S-SHARE must pass before the freeze, because it decides `page.mainText`. A golden-request test replays requests recorded from every released app version, seeded from sanitized spike captures, so an old app can always upload. Before the freeze the contract changes only together with its fixtures |
| `apiVersion` | An integer feature level, incremented with each additive feature the client may detect |

### 6.4 API surface (v1)

This table includes planned v1 routes. The [shared contracts](../../packages/core/src/contracts/)
and [public route list](../../apps/server/src/app/public-routes.ts) define the current surface.

| Method and path | Auth | Purpose |
|---|---|---|
| `GET /v1/meta` | public | Instance identity, public URL, server and API versions, upload limit and available capture capabilities |
| `GET /*` (bundled client) | public | Expo app navigation and published assets. Unmatched API requests still return a 404 envelope. |
| `POST /v1/pairing/claim` | public, strict rate limit | `{code, deviceName, platform}` → `{deviceId, token}` |
| `GET /v1/devices` | any | Devices with `last_seen_at`; the caller's row is flagged |
| `DELETE /v1/devices/self` | any | Unpair the calling device (its token is revoked) |
| `PUT /v1/captures/{id}` | any | Idempotent multipart create. Wire contract §9.8, idempotency §9.6 |
| `GET /v1/captures/{id}`, `GET /v1/captures?status=active` | any | `CaptureSummary` (§9.8). The single read adds `draft` (§8.8) |
| `GET /v1/captures/{id}/evidence` | any | Provenance view; also feeds the "write it myself" editor (§9.5) |
| `POST /v1/captures/{id}/retry` | any | `{expectedRunNo, allowDuplicate?}`. Allowed from `needs_input`, `failed`, `draft_ready` |
| `POST /v1/captures/{id}/commit` | any | `CommitBody` (§8.8) → 201 `{recipeId}`. From `draft_ready`; from `needs_input` or `failed` as a manual recipe (§8.4). A repeat on a committed capture returns 200 with the same `recipeId` |
| `DELETE /v1/captures/{id}` | any | Discard |
| `GET /v1/recipes` | any | List and search: `q, ingredient, season, maxTime, tag, cuisine, collection, scope=personal\|catalog\|all, sort=relevance\|recent\|title\|rating\|cooked, cursor, limit`. `sort` defaults to `relevance` with `q`, else `recent`. `cuisine` is free text in v1, matched after normalization; the editor suggests values already used |
| `POST /v1/recipes`, `GET/PATCH/DELETE /v1/recipes/{id}`, `POST /v1/recipes/{id}/adopt` | any | CRUD with `RecipeWrite` (§8.8; PATCH carries `version`), catalog adoption |
| `GET /v1/units`, `POST /v1/ingredients/shopping` | any | Units and ordered ingredient metadata for recipe costs and shopping |
| `POST /v1/ingredients/match` | any | Batch parse and match lines for review in the editor |
| `POST /v1/ingredients/names` | any | Confirm an additional name or create a personal ingredient. See [ADR 0004](../adr/0004-explicit-ingredient-memory.md). |
| `POST /v1/stores/s-kaupat/{locations,location,search,suggestions}` | any | [Store and pricing contracts](../features/shopping.md) |
| `GET/POST… /v1/tags`, `/v1/collections`, `/v1/cook-logs` | any | Library |
| `GET /v1/assets/{id}?variant=thumb` | any | Stream with range and ETag, or 302 to a presigned GET (S3) |
| `GET /v1/diagnostics` | any | Version, failed jobs, DB size, last backup, detected client IP and storage checks |
| `GET/PATCH /v1/settings` | any | Non-secret owner preferences, including the scrubber's identity strings (§9.7) |
| `GET /health/live`, `GET /health/ready` | public | Liveness and database readiness |

### 6.5 Auth and pairing

The CLI issues a single-use code and a `forkcast://pair` link. Codes expire
after five minutes. Clients read server metadata and show the host before
claiming a code. The server stores hashes of revocable device tokens. Each
paired device can read and modify the cookbook, including deleting recipes.

The native client keeps the token in SecureStore. The browser prefers session
storage, with local storage or memory as fallbacks. Both use a bearer token.
Owners generate codes and revoke other devices via the CLI. A paired device
can revoke itself. There is no password setup or web session endpoint.

Every route declares `auth` in the shared contract. A route without an auth
policy or an unlisted public route fails boot. The guard accepts a valid
device token on `any` routes. Reserved `session` routes reject requests until
a session strategy exists. The web wildcard can only serve the generated
app and entries from its static asset manifest. See [ADR 0005](../adr/0005-self-hosted-defaults.md).

### 6.6 Jobs and queue

[CaptureQueuePort](../../apps/server/src/infra/adapters/queue/port.ts) separates the
worker from pg-boss. The [queue adapter](../../apps/server/src/infra/adapters/queue/pg-boss-queue.ts)
owns retry limits, deadlines, worker concurrency and the dead-letter queue.

| Rule | Implementation |
|---|---|
| Ownership | A job carries `captureId`, `runNo` and optional `allowDuplicate`. The capture row records the run, attempt token and status. |
| Transactional enqueue | `boss.send(..., {db: fromPrisma(tx)})` runs in the transaction that creates or retries the capture. |
| Routing | Audio, images and video use `capture-heavy`, including inherited media and mixed shares. Other imports use `capture`. |
| Retries | pg-boss retries transient failures within the same run. An explicit retry checks `expectedRunNo`, increments the run and invalidates the old attempt. |
| Fencing | Claiming an active job increments `attemptToken`. Guard writes by capture, run, token and active state. A discard or supersession invalidates outstanding work. |
| Terminal failure | Only an active capture of the same run can transition to `failed` from the dead-letter handler. |
| Provider calls | Check the current run and attempt before transcription or recipe extraction, including escalation. Reuse an existing transcript when available. |
| Maintenance | A separate scheduled job runs capture garbage collection. |

### 6.7 Storage

| Item | Choice |
|---|---|
| Port | `StoragePort { put(key, stream, meta), get(key) → stream, delete(key), list(prefix), url(key) }` |
| Keys | Content-addressed: `media/<sha256[0:2]>/<sha256>`. The `asset` table deduplicates by sha256 and has `created_at` |
| Lifetimes | **Expiry belongs to references, never to blobs.** Purges delete evidence rows. Asset GC deletes an `asset` and its blob only when no row references it (`capture_evidence`, `recipe.image_asset_id`, `recipe_provenance`) and it is older than 24 h, which protects in-flight uploads |
| Reconcile | `forkcast storage check` (weekly cron and after restore): blobs without an `asset` row are deleted; `asset` rows without a blob are reported in Diagnostics |
| Drivers | `local` (default, named volume). `s3` (`@aws-sdk/client-s3`, enabled by env; reads answer 302 to a short presigned GET) |
| Uploads | Always streamed through the API. No presigned PUT, so the outbox never depends on signed URLs |
| Temp area | `tmp/` holds in-flight uploads only, swept after 1 h, included in the media archive |
| S3 in compose | Not bundled (MinIO CE is archived). Garage or SeaweedFS can be set up as external config |
| Derivatives | Thumbnails plus a thumbhash, made with `sharp` at acquire, stored as separate `asset` rows |

### 6.8 Errors

- `AppError {code, status, message, details, cause, expose}`, a code catalog, and `throwErr`.
- One `renderError` maps errors in this order: AppError, Prisma errors, Fastify client
  errors, then an opaque 500.
- Envelope: `{code, message, requestId, details?}`. Validation errors are 400 `VALIDATION`
  with `details.issues`. `requestId` is echoed in `x-request-id`.
- Messages are in English. Clients map `code` to FR/EN strings.
- Forkcast codes: `CAPTURE_TOO_LARGE`, `UNSUPPORTED_SOURCE`, `PROVIDER_UNAVAILABLE`,
  `UNSUPPORTED_FILE` (422), `PAIRING_CODE_INVALID`, `VERSION_CONFLICT` (optimistic lock,
  stale `draftVersion`), `INVALID_TRANSITION`, `CLIENT_TOO_OLD` (426). Capture
  `error_code` and `needs_input_reason` values are listed in §9.8.

### 6.9 Config

| Item | Choice |
|---|---|
| Parsing | `parseEnv` is a pure function over Zod fragments. Nothing else reads `process.env`. Every secret also accepts `X_FILE`, for compose `secrets:` |
| Prefix | `FORKCAST_` |
| Required | `DATABASE_URL`, `PUBLIC_URL`, `SECRET_KEY`, `AI_PROVIDER`, `ASR_PROVIDER` |
| Provider selectors | Each must be explicit. Both accept `off`. See [AI and speech](../ai.md) for compatible combinations, keys and model overrides. |
| Provider keys | `AI_API_KEY` and `ASR_API_KEY` accept direct or file values. Resolved credentials stay on the server. |
| Generation | [init-env.sh](../../deploy/scripts/init-env.sh) generates the database password and server key and writes both selectors as `off`. |

### 6.10 Observability

- pino JSON to stdout, request id `req_<uuid>`. An AsyncLocalStorage context (`store.run`,
  never `enterWith`) feeds the mixin: request id, principal, and `captureId`/`jobId` in jobs.
- Redacted fields: `authorization`, `cookie`, `set-cookie`, `*.token`, `*.apiKey`.
- Capture status and reason codes tell the UI when the user can supply more evidence.
- A diagnostics dashboard and failure notifications remain proposals.
- No third-party telemetry.

### 6.11 Security notes

| Threat | Mitigation |
|---|---|
| SSRF from server-side URL fetch | The `page-fetch` adapter resolves DNS, denies private, loopback and link-local ranges, re-checks on every redirect, and caps redirects, size (2 MB) and time (15 s). The server fetch carries no cookies |
| Viewer identity in shared pages | Deny-by-default distill on a cookie-less phone fetch, scrubber, retention rules (§7.4, §9.7) |
| Prompt injection through captions and pages | Evidence is data. Extraction calls get no tools. Output is Zod-validated and rendered as text only |
| Untrusted pairing link replacing the current server | Confirmation shows the host and that it replaces the current server. Outbox rows drain only to the `instanceId` they were created for (§7.4) |
| Stolen device token | Revocation (`forkcast devices revoke` or web Settings; a device can only unpair itself), `last_seen_at` display, hashed storage. Blast radius is a stated decision (D3) |
| Upload abuse | Explicit multipart `limits` (`fileSize`, `files`, `fieldSize`), `MAX_UPLOAD_MB`, rate limits |
| Spawned binaries | Argument arrays, no shell, timeouts, duration caps |

## 7. Client (Expo universal)

### 7.1 Stack

Pins from the spike: `expo ~58.1.1`, `react 19.3.0`, `react-native 0.88.1`,
`expo-share-intent ^9`. Expo packages are always added with `npx expo install`.

| Concern | Choice |
|---|---|
| Routing | Expo Router 58, typed routes, routes only in `src/app` |
| Server state | TanStack Query 5 + the typed fetch over `@forkcast/core/contracts` + per-feature `queryOptions` |
| Local DB | `expo-sqlite` (native only) |
| Forms | react-hook-form + Zod 4 (schemas from `contracts`) |
| UI state | zustand 5 (cooking session, preferences) |
| Styling | Uniwind (Tailwind v4 for RN, supports web; fallback: StyleSheet tokens) |
| Content components | **HeroUI Native** behind `src/ui` wrappers for buttons, fields, chips and grouped lists. Expo Router owns native tabs and full-screen navigation ([ADR 0003](../adr/0003-full-screen-mobile-tasks.md)). On iOS the segmented control uses the SwiftUI picker through `@expo/ui`. A wrapping React Native control handles narrow layouts, larger text, validation states and other platforms. Web adapters keep native imports out of the web bundle. |
| i18n | i18next + react-i18next + `expo-localization` |
| Lists and images | `@shopify/flash-list`, `expo-image` |

### 7.2 Structure

```text
apps/client/src/
├── app/                             routes only
│   ├── _layout.tsx, +native-intent.tsx
│   ├── pair, settings
│   ├── (tabs)/_layout.tsx           native tabs with a web fallback
│   ├── (tabs)/(library)/index, add, captures, search/index
│   ├── recipe/new, [id], [id]/edit
│   ├── capture/new, media, voice, [id]
│   ├── planning, courses             previews accessible from Settings
│   └── cook/[id]                    full-screen cooking steps
├── features/<name>/{api,model,ui}   recipes, capture (incl. outbox), review, cooking, settings
├── ui/                              design-system primitives + wrappers around @expo/ui
├── lib/                             api, auth, storage, i18n, platform
└── locales/{en,fr}.ts
```

The root stack gates access to Library, Add, Drafts and Search. Drafts shows a count
of pending local and server captures. Settings opens from the library toolbar.

### 7.3 Data layer and offline

| Item | Choice |
|---|---|
| API client | `createApiClient({baseUrl, auth})` in `src/lib/api`. Adds credentials and `x-request-id`, maps the error envelope to an `ApiError`. Auth: `bearer` (native), `cookie` (web) |
| Base URL | Web: `location.origin`. Native: from pairing. The IPA works with any instance |
| Query defaults | `staleTime` 30 s. Retry network errors only (max 2). `networkMode: 'offlineFirst'` for reads. `onlineManager` uses `expo-network`, `focusManager` uses `AppState` |
| Read cache | Native only: TanStack persister over `expo-sqlite/kv-store`, only queries with `meta.persist` (recipe list and detail, collections, catalog suggestions), `maxAge` 14 d, buster = app version + `apiVersion` |
| Offline writes | **Captures only.** Recipe edits need connectivity (no conflict resolution). Recipe writes carry a `version` (409 `VERSION_CONFLICT`) |
| Filters | Library filters live in URL search params, parsed with Zod |
| Capture status | Poll `GET /v1/captures?status=active` while the app is foregrounded and a capture sent from this device is not terminal, or while the Captures tab is visible: 1 s, then 2 s, then 5 s backoff |
| Draft ready (PRODUCT §4.1) | A capture shared during this app session that reaches `draft_ready` or `needs_input` while the app is foregrounded shows an in-app banner that opens the editor or the capture. On resume, the Captures tab shows a badge counting `draft_ready` and `needs_input` captures. No draft-ready notification in v1: the app is suspended in the background and polls nothing |

### 7.4 Capture outbox and share extension

Outbox: own DB file, `PRAGMA user_version` migrations, in `features/capture` on
`expo-sqlite`. Tables: `outbox_capture(id /*UUIDv7*/, instance_id, kind, status,
payload_json, attempts, next_attempt_at, last_error, server_state, created_at)` and
`outbox_file(id, capture_id, path, mime, size, role)`. States: `staged → preparing →
uploading → sent`, plus `retrying`, `blocked_auth`, `blocked_version` and `dead`. The
transition logic is pure functions over a small driver interface, tested with jest-expo and
an in-memory fake.

| Rule | Detail |
|---|---|
| Enqueue | Copy shared files out of the app-group container into `Paths.document/outbox/<id>/`, stamp the current `instanceId`, then call `resetShareIntent()`. The id is never reused |
| Before pairing | A share that arrives before the first pairing is stored with `instance_id = null`, stays `staged`, and shows as "Waiting for server". The first successful pairing stamps every null row with the new `instanceId`, then drains them (jest-expo test) |
| Page fetch on the phone | **Cookie-less**: `credentials: 'omit'`; S-SHARE checks against a test server that no `Cookie` header leaves the app *(verify)*. Safari UA first, then `facebookexternalhit`. 15 s and 2 MB caps |
| Distill (deny by default) | Send only `og:*`, JSON-LD, title and canonical URL. For non-social hosts without a JSON-LD Recipe, add the readability main text (header, nav, forms, comments and account chrome removed; 100 KB cap) if `@mozilla/readability` + `linkedom` runs on Hermes (S-SHARE). Otherwise send the URL only and the server fetches it anonymously. **Never raw or trimmed HTML** |
| Safari preprocessor | Collects only `__url`, `__selection` and `__jsonld`. The spike's `__html` (rendered DOM with the user's Safari session) is removed |
| Files | `File` from `expo-file-system` as a streamed `FormData` part *(verify on SDK 58, spike S-UP)*. Images are downscaled to 2048 px. v1 has no background upload, so an upload over 20 MB shows "Uploading - keep Forkcast open" |
| Drain triggers | App start, foreground, network regain, after enqueue. Backoff 5 s → 15 min. A row drains only to the instance it was stamped with |
| Response handling | 2xx → `sent`. 401/403 → `blocked_auth` (resumes after re-pairing to the same instance). 426 → `blocked_version`. Network, 408, 429, 5xx → `retrying`. Other 4xx (400, 413, 422) → `dead`. Dead items stay visible with Retry and Delete |
| Resend pre-check | `attempts` is incremented before each request starts. When `attempts > 0`, the outbox first calls `GET /v1/captures/{id}`: 200 → `sent`, 404 → upload, anything else → the mapping above. A replayed large body may reach the client as a network error instead of the server's 200 *(inference)*, so the pre-check, not the PUT response, ends the loop |
| Re-pair to another instance | The app asks whether to move pending captures to the new server or delete them |
| Web | No outbox. Direct send with retry and an in-memory pending list. URL captures are fetched by the server |

The share extension hands the payload to the host app. `+native-intent.tsx` keeps
share URLs out of route navigation. `CaptureShareHost` queues the import and displays
a brief confirmation. When the current screen permits it, the app opens the draft
or the inbox. It leaves an active editor or cooking session in place.

On foreground entry or after a successful scheduled upload, the client retries
active, idle reads that failed with a network error. This also restores the library
and its collections after an offline import. The outbox remains responsible for writes.

Limits: iOS cannot return to the source app; the extension has no custom UI with this
library; Instagram shares give only a URL; Android `EXTRA_TEXT` often wraps the URL in
prose, so the URL is extracted with a regex.

Activation rules: one URL or page, text, up to 10 images, 1 movie, no other file types
(the spike allowed 20 images, 10 movies and 10 files). **One share is one capture**: every
part becomes evidence of that capture, in order (§9.8). Exactly one extension target. Cold
and warm start and a several-photos share are on the device checklist.

### 7.5 Pairing on the client

The CLI prints a pairing link and a separate code. Open the link in the
native app or enter the server address and code. The web client starts on
the code form with its own origin prefilled. Confirm the displayed server
before exchanging the code for a device token. The native share extension
does not need the token.

Settings offers a separate confirmation to disconnect this device. The client
revokes its own device via `deleteDeviceSelf` before clearing the local session.
An explicit unauthenticated response also allows local sign-out. A network error
keeps the session available for retry. Queued imports remain tied to their instance.

Server URL change: when `/v1/meta.publicUrl` differs from the stored base URL, the app
offers to switch, and switches only if the new URL answers with the same `instanceId`.

### 7.6 Voice

Record, then transcribe on the server. `expo-audio` records m4a on native; web uses
MediaRecorder (may produce webm without duration). Mono AAC ~32 kbps, 10 min cap, foreground
only, metering waveform. The clip goes through the outbox as `kind: voice` with a `locale`
hint, so it works offline. Live on-device recognition is deferred (docs do not list SDK 58).

### 7.7 Cooking mode

Design fixed now, basic version after the v1 core (§15).
- `cook/[id]` uses the full screen. A zustand store persisted in kv holds
  `{recipeId, step, servingsScale, checked, timers[{endsAt, notificationId}]}`. Timers use an
  absolute `endsAt`, reconciled on foreground. `useKeepAwake` only while mounted.
- Local notifications with `enableRemoteNotifications: false`, so no APNs entitlement
  (spike S-NOTIF). Android: a `timers` channel, exact alarms when granted. Web: in-page alarm.
- Step timers come from `step.durationSec`, with a regex fallback.

### 7.8 i18n

i18next with typed resources (`locales/en.ts`, `fr.ts`, `as const`), one namespace per
feature, bundled statically, detection via `expo-localization`, user override in kv sent as
`Accept-Language`. Permission strings come from app-config `locales`. A CI script checks
key parity. Recipe text stays in its source language; ingredient labels come from the
catalog in the UI language.

### 7.9 UI and native feel

- Own primitives in `src/ui/` (Screen, Text, Button, Card, Field, TaskModal, EmptyState,
  ListRow) on Uniwind tokens, system fonts, automatic dark mode.
- Expo Router provides NativeTabs and a root stack. See ADR 0003 for full-screen tasks.
- `@expo/ui` only behind `src/ui` wrappers (lint rule).
- Layouts make no fixed-portrait assumption: iPhone apps are resizable on iOS 27.

### 7.10 Web and large screens

Expo exports a single-page app during the Docker build. Fastify serves the
entry document and generated assets from the API origin. The entry document
is revalidated and only fingerprinted assets get immutable caching.
JavaScript loads from the app origin. A browser navigation can resolve to
the entry document while unmatched API, health and asset paths stay errors.

Large-screen planning is a future feature. The [pairing flow](#65-auth-and-pairing)
is shared with native devices today.

## 8. Data model

### 8.1 Platform choices

| Item | Choice |
|---|---|
| Database | **PostgreSQL 18** (official `postgres:18` image; `unaccent` and `pg_trgm` from contrib). The PG 18 image mounts its data volume at `/var/lib/postgresql` *(verify against the image README)* |
| ORM | **Prisma, exact pin** (`prisma-client` generator, `@prisma/adapter-pg`), multi-file schema. Decided at skeleton time: if Prisma 8 is GA before the first migration is written, start on 8. Otherwise pin 7.x and move to 8 inside v1, before real data exists |
| IDs | `uuid` PK with `dbgenerated("uuidv7()")`. Captures use the client-generated UUIDv7. Seeded catalog rows get a deterministic UUIDv5 from their immutable `key`. `unit.id` is a text code (`g`, `ml`, `tbsp`) |
| Enums | `text` + `CHECK`, mirrored by `as const` maps in `contracts` |
| SQL escape hatches | CHECK constraints, GIN/trigram indexes, partial unique indexes and text-search configs are hand-written in `migration.sql`. A `schema-invariants` integration test asserts them. Ranking and trigram queries use `$queryRaw` in `db-access.ts` |
| Foreign keys | `recipe.capture_id`, `capture.recipe_id` and `recipe.source_recipe_id` are `ON DELETE SET NULL`. Capture children cascade |
| Soft delete | `recipe.deleted_at` (trash, purged after N days). Catalog recipes use `catalog_status = retired`, never a hard delete. Catalog ingredients use `status` + `merged_into_id`. Everything else is hard-deleted |
| Migrations | Forward-only, expand/contract: each release's migrations keep the previous app image working, so a rollback is an image downgrade, not a restore (§11.3) |
| pgvector | Deferred until the eval shows many unresolved lines. The pgvector image is a drop-in change |

### 8.2 Canonical ingredient catalog (v1 core)

v1 migrates only what v1 reads. Later catalog tables are in §8.7.

| Table | Key columns |
|---|---|
| `unit` | `id` text PK, `dimension` (mass, volume, count, other), `to_base` numeric (to g, ml or 1), `system` (metric, us, fi) |
| `unit_alias` | `unit_id, lang, text, is_display, is_abbrev` ("cuillère à soupe", "càs", "tbsp", "rkl", "dl") |
| `ingredient` | `id, key` (unique, immutable slug), `parent_id` (single-parent tree), `category_id`, `origin` (seed, user, ai), `status` (active, provisional, deprecated), `merged_into_id, default_unit_id, locked` |
| `ingredient_category` | `id, key, aisle_order` |
| `ingredient_alias` | `ingredient_id, lang` (fr, en, fi, und), `name, name_norm` (lower + unaccent), `kind` (label, alias, plural, misspelling), `is_primary, source` (seed, user, ai). Trigram GIN on `name_norm`. Unique on `(ingredient_id, lang, name_norm)`. One primary per (ingredient, lang) |
| `ingredient_conversion` | `ingredient_id, unit_id, grams_per_unit, source, confidence`. Covers density (`ml`/`cup` rows) and piece, clove or slice weights |

Units in the same dimension convert through `to_base`. Volume to mass needs a
density or unit-specific weight. A piece weight or a personal conversion can
connect counts to mass. Unknowns stay separate and visible in the subtotal.

[Ingredient identity](../features/ingredients.md) distinguishes a recipe choice
from a confirmed catalog change. New personal ingredients are active with
`origin=user`. Automatic provisional entries, a review queue and merging remain
outside the implemented flow. Seed refresh upserts by key and preserves locked
and user-owned data. The versioned JSONL catalog contains French, English and
Finnish labels and draft weights. Nutrition remains deferred.

Seed files (one JSON object per line, validated by Zod schemas in the server's seed module):

| File | Record |
|---|---|
| `manifest.json` | `{catalogVersion: "YYYY.MM.n", sources: [{name, licence, url}]}` |
| `units.jsonl` | `{id, dimension, toBase, system, aliases: [{lang, text, isDisplay, isAbbrev}]}` |
| `categories.jsonl` | `{key, aisleOrder}`. Labels live in the client locales, keyed by `key` |
| `ingredients.jsonl` | `{key, parentKey?, categoryKey, defaultUnitId?, aliases: [{lang, name, kind, isPrimary}], conversions: [{unitId, gramsPerUnit, source, confidence}]}` |

Key rules: `key` is an immutable English slug (`^[a-z0-9]+(_[a-z0-9]+)*$`), never reused.
Row ids are UUIDv5 of `key` under a fixed namespace constant in `core/contracts`. A record
that changes a key fails the seed check. The **v0 seed** is every unit plus about 50
ingredients, reviewed by the owner. The full seed and the `catalog-draft` workflow (prompt,
review checklist, NOTICE) come with the `catalog-seed` feature spec in step 3.

| Later source (v2) | Licence | Use |
|---|---|---|
| Open Food Facts taxonomy | ODbL (DbCL contents), legal reading needed | More candidates, multilingual names, Wikidata ids |
| Fineli | CC BY 4.0 *(verify on THL)* | Finnish names |
| Ciqual | French open licence *(verify)* | French names |
| Seasonality (Finland) | No open dataset found | LLM draft, human review |
| Recipe datasets (RecipeNLG, Recipe1M+) | Non-commercial | Never bundled |

### 8.3 Recipes and library

| Table | Key columns |
|---|---|
| `recipe` | `id, scope` (personal, catalog), `catalog_status` (active, retired; catalog rows only), `title, language` (BCP-47), `description, servings?` (null = unknown), `servings_estimated, prep_min, cook_min, total_min, times_estimated, cuisine, rating, source_kind, source_url, source_url_norm, source_author, captured_at, capture_id?, image_asset_id?, origin` (captured, manual, ai_generated, adopted), `source_recipe_id?, source_version, license, attribution, version` (optimistic lock), `deleted_at`. A CHECK requires catalog rows to carry `source_url`, `license` and `attribution` |
| `recipe_provenance` | `recipe_id, kind` (user_text, caption, transcript, jsonld, page_text, image), `text?, asset_id?, lang, created_at`. Copied from evidence at commit, after the privacy scrubber. Kept as long as the recipe |
| `recipe_ingredient_group` | `recipe_id, position, title` |
| `recipe_ingredient` | `recipe_id, group_id?, position, raw_text` (always kept), `name_text, note, quantity_min, quantity_max, unit_id?, qty_origin` (source, estimated, unspecified), `ingredient_id?, optional, match_status` (matched, ambiguous, unmatched, manual), `match_confidence` |
| `recipe_step` | `recipe_id, position, text, duration_s?` |
| `recipe_search` | `recipe_id` PK, `language, tsv` (GIN). Updated in the recipe write transaction. A `reindex` script rebuilds it |
| `tag` (`kind`: user, season), `recipe_tag`, `collection`, `collection_recipe` | Library organisation. Four season tags are seeded |
| `cook_log` | `recipe_id, cooked_at, rating, note, servings` (open decision 11) |

Rules:
- Lines are always stored, even when unmatched, so capture never blocks on the catalog.
- A null quantity means "to taste". It is neither scaled nor aggregated.
- The `season` filter (PRODUCT §4.2) matches season tags set in the editor. v2 adds a
  derived score from ingredient seasonality.
- Catalog recipes enter through the capture engine with `capture.target_scope = catalog`,
  set only by a server-side ingest path (`forkcast catalog ingest`, §6.1, which requires a
  licence and an attribution; the feeding strategy is open in PRODUCT §4.3). v1 acceptance
  for the catalog foundation: one recipe ingested end to end, found with `scope=catalog`,
  and adopted (§15 step 3). Adoption copies a catalog recipe and its children with `source_recipe_id`
  + `source_version`. Default queries filter `scope = personal`; search accepts `scope`.
- No translation tables.

Search: text-search configs `fts_fr`, `fts_en` and `fts_fi` copy the built-in configs and
add `unaccent` before the stemmer. Queries use `websearch_to_tsquery` in the user's
language, with a `pg_trgm` fallback. Cross-language ingredient search resolves the term
through `ingredient_alias` to an `ingredient_id` ("poulet" finds an English chicken recipe).

### 8.4 Capture, evidence and assets

The [Prisma schema](../../apps/server/database/prisma/schemas/capture.prisma) defines
the stored fields. A capture has a primary input kind and an intent. The server selects
the applicable source during acquisition (§9.2). The public `sourceKind` describes
provenance, such as `web` or `social`. Several sources may share this value.

| Table | Responsibility |
|---|---|
| `capture` | Input, URL and deduplication key, run and attempt identity, status, reason, versioned draft and links to the previous capture, duplicate or committed recipe |
| `capture_evidence` | Text or asset reference, role, metadata, optional expiry and inheritance. The unique key is `(capture_id, part_key, ordinal, kind)`. |
| `asset`, `asset_variant` | Content-addressed media and derived images |

[Capture transitions](../../packages/core/src/capture/state-machine.ts) cover retries,
discard and commit. The worker claims a queued capture, acquires evidence, then converts
it to a draft. It can stop at `needs_input` or `failed`. Saving a new draft increments
`draftVersion`. Committing checks this version under a row lock and copies provenance
to the recipe. A manual commit can also resolve `needs_input` or `failed`.

To supply missing information, the client uploads a **new capture** with
`meta.supersedesId`. The upload transaction locks the parent, copies its evidence
references with an `inherited:` key prefix, fills absent URL and hints from the
parent and discards it. A missing parent returns 404. An ineligible or already
superseded parent returns 409. This lets a screen recording complete a shared link
without re-uploading the original material.

A retry reuses the current capture. For `DUPLICATE_URL`, the user can open the
existing recipe or retry with `{expectedRunNo, allowDuplicate: true}`.

### 8.5 Auth and system tables

`device(id, name, platform, token_hash, created_at, last_seen_at, revoked_at)`,
`pairing_code(code_hash, expires_at, used_at)`, `setting(key, value jsonb)`,
`instance(id, created_at)` (single row, the `instanceId`),
`data_migration(id, applied_at, catalog_version?)`. Web only: `owner` (single row),
`web_session`, `setup_token`. pg-boss tables live in the `pgboss` schema.

### 8.6 ERD (v1)

```text
unit ─< unit_alias
unit ─< ingredient_conversion >─ ingredient ─< ingredient_alias
ingredient_category ─< ingredient ─┐ (parent_id, merged_into_id self-refs)
                                   │
recipe ─< recipe_ingredient_group ─< recipe_ingredient >─ ingredient (nullable), unit (nullable)
recipe ─< recipe_step;  recipe ─1 recipe_search;  recipe ─< recipe_provenance >─ asset (nullable)
recipe >─< tag (recipe_tag);  recipe >─< collection (collection_recipe);  recipe ─< cook_log
recipe >─o recipe (source_recipe_id, SET NULL)        recipe >─o asset (image)
capture ─< capture_evidence >─o asset
capture >─o capture (supersedes_id)
capture ─o recipe (committed_recipe_id and recipe.capture_id, both SET NULL)
device   pairing_code   setting   instance   (web only: owner ─< web_session, setup_token)
```

### 8.7 Later entities (specified now, not migrated in v1)

v1 keeps what these need: base-unit conversions, aliases, nullable `ingredient_id` lines
and `recipe.scope`. Everything below arrives through additive migrations.

| Phase | Tables or columns |
|---|---|
| v2 catalog | `ingredient_package(ingredient_id, region, qty, unit_id, label)` (pack sizes per region); `ingredient_seasonality(ingredient_id, region` default `FI, peak_months smallint[], available_months smallint[])`; `ingredient_external_ref(ingredient_id, scheme, value)`; `ingredient.perishability`, `ingredient.shelf_life_opened_days` |
| v2 planner | `plan_day(date PK, headcount, note)`; `meal_slot(id, date, slot` (lunch, dinner), `kind` (cook, leftovers, eating_out, skip), `recipe_id?, headcount?` (null inherits `plan_day.headcount`), `extra_portions, time_budget_min?, locked)`; singleton `planner_settings` (default headcount, meals per day) |
| v2 leftovers | `leftover(id, source_slot_id, recipe_id, portions, cooked_on, expires_on)`, separate from `pantry_item` |
| v2 pantry | `pantry_item(ingredient_id, quantity_base, base_unit, opened_at, expires_on, location, source)` |
| v2 shopping | `shopping_list`, `shopping_list_item(ingredient_id?, free_text?, needed_base, purchase_qty, package_ref, checked, origin)`, `shopping_item_source(item_id, meal_slot_id, recipe_id, line_snapshot jsonb, qty)`. The snapshot keeps the line's quantity and unit, so recipe edits or catalog re-imports never leave a dangling reference |
| v2 prices | `ingredient_price_estimate(ingredient_id, cents_per_base_unit, source)` |
| v3 chaining | `pack_allocation(pantry_item_id, meal_slot_id, qty_base)`: the part of a bought or opened pack each slot consumes |
| v3 stores | `store_provider`, `store`, `store_product(provider_id, external_id, gtin?, name, brand, pack_qty, pack_unit_id, pack_base_qty, available, last_seen_at, raw jsonb)`, `store_price` (append-only), `ingredient_product_map(ingredient_id, store_product_id, quality, rank, source, confidence)` |

Headcount is a planning input (PRODUCT §3), never a recipe property: scaling multiplies
`headcount / recipe.servings` at plan or cook time.

### 8.8 Canonical recipe and draft schema

The wire and draft shape, in `@forkcast/core/contracts/recipe.ts`. The §8.3 tables are its
storage. Pseudo-Zod; objects strip unknown keys.

```text
QtyOrigin   = 'source' | 'estimated' | 'unspecified'
MatchStatus = 'matched' | 'ambiguous' | 'unmatched' | 'manual'

Line = {
  key:             string          // stable id within a draft (nanoid); tracks the line through review
  rawText:         string          // source wording, always kept
  nameText:        string          // ingredient name as written
  note:            string | null   // "finely chopped"
  quantityMin:     number | null   // null = to taste / unspecified
  quantityMax:     number | null   // ranges only, ≥ quantityMin
  unitId:          string | null   // canonical unit.id; an unknown unit stays in rawText
  qtyOrigin:       QtyOrigin
  optional:        boolean
  ingredientId:    uuid | null
  matchStatus:     MatchStatus
  matchConfidence: number | null   // 0..1
}
DraftLine = Line & {
  suggestions: {ingredientId, label, confidence}[]                  // ≤ 3, for "confirm"
  proposed:    {key, names: {lang, name}[], categoryKey: string | null} | null
                                                                     // new ingredient, created at commit
}
Group  = { title: string | null, lines: Line[] }   // a recipe without headings has one untitled group
Step   = { text: string, durationSec: int | null }
Recipe = {
  title: string, language: BCP-47, description: string | null, cuisine: string | null,
  servings: number | null, servingsEstimated: boolean,
  times: {prepMin, cookMin, totalMin: int | null}, timesEstimated: boolean,
  groups: Group[], steps: Step[],
  source: {kind, url: string | null, author: string | null},
  origin: 'captured' | 'manual' | 'ai_generated' | 'adopted',
  imageAssetId: uuid | null, tagIds: uuid[]
}
Draft = Recipe, with DraftLine in place of Line, & {
  warnings: {code, path: string | null, evidenceIds: uuid[]}[]       // CONFLICT, UNIT_UNKNOWN, …
}
```

| Schema | Used by | Difference from `Recipe` |
|---|---|---|
| `LlmRecipe` | JSON Schema for `extract.*` and `generate.recipe` | No `key`, ids, match fields, `suggestions`, `proposed`, `source`, `origin`, `imageAssetId` or `tagIds`. `unitText` (free text) replaces `unitId`, and code maps it. Every key is present and nullable rather than optional, as structured output requires *(verify per provider)*. Code adds the rest |
| `Draft` | `capture.draft`, `GET /v1/captures/{id}` | Adds `suggestions`, `proposed`, `warnings` |
| `CommitBody` | `POST /v1/captures/{id}/commit` | `{draftVersion, recipe: RecipeInput}`. `RecipeInput` is `Recipe` with `proposed` kept on lines; `suggestions` and `warnings` are dropped |
| `RecipeWrite` | `POST/PATCH /v1/recipes` | `RecipeInput`, plus `version` on PATCH |
| `RecipeView` | recipe reads | `Recipe` + `id, version, scope`, a provenance summary and ingredient labels in the UI language |

The recipe and the instance catalog have separate writes.

- A manual association applies to one recipe line. A manual null id explicitly
  removes the link. Creating a food or remembering an alias takes a separate
  confirmation in the editor under [ADR 0004](../adr/0004-explicit-ingredient-memory.md).
- A quantity the user edits or confirms is sent with `qtyOrigin: 'source'`.
- The differences go to `capture.review_diff`. Groups, lines (position = array order) and
  steps map to `recipe_ingredient_group`, `recipe_ingredient` and `recipe_step`.

## 9. Capture engine pipeline

### 9.1 Sequence

```text
Phone or web client      Capture API                 Worker
    │ PUT /v1/captures/{id}  │                          │
    ├───────────────────────►│ check replay, stage files │
    │                        │ prepare client evidence   │
    │                        │ transaction               │
    │                        │   inherit old evidence    │
    │                        │   save parts and enqueue ─┼─► pg-boss
    │◄── 202 or 200 replay ──┤                          │
    │                        │                          │ claim run and check duplicates
    │                        │                          │ acquire missing evidence
    │                        │                          │ convert and match ingredients
    │                        │                          │ verify facts and validate draft
    │                        │◄── guarded status write ──┤
    │ GET /v1/captures/{id}  │                          │
    ├───────────────────────►│                          │
    │◄── status and draft ───┤                          │
    │ review and edit        │                          │
    ├──── POST /commit ─────►│ check version, save recipe and provenance
```

The client can leave after upload. The worker can request more input at acquisition
or conversion and only publishes a draft for the current attempt.

### 9.2 Sources

The [source contract](../../apps/server/src/modules/capture/v1/sources/source.ts)
pairs an identifier and revision with an acquisition function. Each kind has a typed
input, a set of allowed operations and a result. The
[registry](../../apps/server/src/modules/capture/v1/sources/registry.ts) binds input
kinds to sources. Only URL sources compete for the same input. A site can specialize
the web or social fallback without changing conversion.

| Input | Acquisition |
|---|---|
| Text and prompts | Save the primary text and note as separate scrubbed rows at upload. `intent` determines generation or extraction. |
| URL | Evaluate the stored snapshot first. The web fallback may request an anonymous server fetch through the guarded reader. |
| Social URL | Prefer existing page evidence. Instagram relies entirely on supplied material. With no useful evidence the worker can request a caption or recording. |
| Audio | Reuse a stored transcript or request transcription from the speech provider. |
| Images | Normalize photos, preserve page order and keep up to ten images together as one recipe. |
| Video | Process the uploaded file and combine keyframes with speech when available. |

One share is one capture. A URL inherited from an earlier capture remains relevant
when the new primary input is an image or recording. Keep every supporting part in
the same conversion. Never let a weak caption preempt available media.

See [adding a capture source](capture-sources.md) for a tested example, matching rules,
and where to put new capabilities. Dedicated YouTube and TikTok downloaders remain
future work.

### 9.3 Evidence

- The upload route prepares text, note and distilled page evidence before it opens
  the write transaction. It retains the original JSON-LD ordinals when skipping
  invalid blocks. File roles and order come from the multipart descriptors.
- Generated parts use stable keys so a retry can reuse a transcript, a normalized
  image or a complete set of frames. A replacement keeps inherited evidence distinct
  from new parts.
- A capture can combine page text, a transcript, ordered images and video frames.
  Conversion reads the available evidence together. A complete Schema.org recipe
  takes the deterministic path. A partial recipe contributes text to extraction.
- Commit copies retained text and normalized image references into
  `recipe_provenance`. Raw audio, video and frames expire separately (§9.7).

### 9.4 Deterministic first, then LLM

| Step | Deterministic path | LLM path |
|---|---|---|
| Recipe structure | JSON-LD mapper (`core/capture`): `@graph`, arrays, ISO-8601 durations, yield → servings, `HowToStep`/`HowToSection` | Structured extraction against the `contracts` JSON Schema |
| Ingredient lines | Rules parser (`core/domain`): unicode fractions, ranges, FR/EN/FI unit tables, with a confidence score | One batched call per recipe for low-confidence lines only |
| Catalog match | Full normalized alias, then known preparation forms, then local candidates with bounded trigram assistance | Candidate adjudication by a model remains open |
| Linking | Preserve manual choices and send ambiguous matches and alternative ingredients for review | |

Unrecognized names remain in the recipe draft. The user can confirm an additional
name or create a personal food independently of committing the draft.

### 9.5 Normalization and estimation guardrails (after every LLM output)

- A number marked `source` must appear in the evidence text. Otherwise it becomes
  `estimated`.
- "To taste" or "a pinch" with no number becomes `unspecified`.
- Missing servings: the LLM estimates the yield from the evidence (total quantities),
  checked against a grams-per-serving sanity range, and marks `servings_estimated = true`.
  When no estimate is possible, `servings` stays null and the editor asks. Headcount is
  never used here.
- Units map to canonical `unit.id`. Unknown units stay in `raw_text`.
- A visual extraction can use a stronger model once for invalid structured output
  or unreadable handwriting when the owner configures a second vision model. Outages and rate
  limits follow the queue retry policy. The user can complete a failed import
  manually using its source evidence (§8.4).

### 9.6 Idempotency and dedup

| Case | Response |
|---|---|
| New id | Stage parts and prepare the input. One transaction locks the upload id, rechecks for a replay and creates the queued capture, evidence and job. Return **202** with the summary. |
| Existing id (any status), checked at request start | **200** with `CaptureSummary`. The body is not read; no new job. The client may see a network error instead of the 200 on a large body *(inference)*; the outbox's resend pre-check (§7.4) avoids the loop. An integration test replays a large PUT and checks that either the 200 is readable or the pre-check skips the upload |
| Two concurrent PUTs of a new id (the spike sent twice in 0.5 s) | Both stream; one insert wins (202). The other deletes its own tmp files and returns 200 |
| Cut upload | No row exists. Tmp files are swept after 1 h. The outbox resends the whole request |
| Rolled-back transaction | No row, no job (tested) |
| Commit | Row lock (`SELECT … FOR UPDATE`). Requires `draft_ready` (or `needs_input`/`failed` for a manual commit) and the echoed `draftVersion`, else 409 `INVALID_TRANSITION` or `VERSION_CONFLICT`. A repeat on a committed capture returns 200 with the existing `recipeId` |
| Retry or discard racing a commit or a job | Compare-and-set on `status`; the loser gets 409 `INVALID_TRANSITION` or aborts |

A different payload under an existing id is not detected: ids are client UUIDv7, the outbox
never reuses one, and a collision would be a client bug.

[URL identity](../../packages/core/src/capture/url-identity.ts) is shared by upload
and recipe writes. `normalizeCaptureUrl` strips tracking parameters and recognizes
equivalent Instagram, YouTube and TikTok URLs while preserving meaningful selectors.
The worker checks `source_url_norm` against live personal recipes **before acquisition
or provider calls**. A match yields `needs_input` with `DUPLICATE_URL` and
`duplicateRecipeId`. Explicit continuation uses `allowDuplicate` (§8.4).

Large videos: a single streamed multipart request in v1, safe to resend thanks to the
idempotent id. Resumable upload is deferred.

### 9.7 Retention and privacy of raw inputs

| Data | Retention |
|---|---|
| Fetched page | Never leaves the phone as HTML (§7.4). Only distilled fields arrive |
| In-flight uploads (`tmp/`) | Until the upload transaction; swept after 1 h; included in the media archive |
| Page-derived evidence (`page_meta`, `page_text`) | Scrubbed before it persists. Expires with the capture (below) |
| Raw audio, video and frames | Evidence references expire after seven days. Asset GC then deletes unreferenced blobs. The transcript is the provenance |
| Source images of image captures, recipe photo | Kept with the recipe (`recipe_provenance`, `recipe.image_asset_id`) |
| Capture working set (remaining evidence and the capture row) | Deleted after 90 days by default following commit or discard. FKs from recipes are set null |
| Provenance text (`recipe_provenance`) | Kept as long as the recipe (PRODUCT §4.1) |

Privacy scrubber (`core/capture`): removes email addresses and the owner's configured
identity strings (setting: usernames, display names) from page-derived text before it
persists or is copied to provenance. `pnpm eval:from-capture` re-runs the scrubber and
leaves page evidence out unless `--include-page` is passed.

### 9.8 Capture wire contract (`PUT /v1/captures/{id}`)

The [capture contracts](../../packages/core/src/contracts/capture.ts) define the wire
types, limits and defaults. The v1 contract freezes with the first tagged IPA (§6.3).
Keep new source identifiers and acquisition revisions internal to the server.

Send multipart data with one JSON `meta` part (up to 256 KiB) and media files in
descriptor order. The client supplies the UUID, so a replay can return the existing
summary even when the previous response was lost. Here is a minimal URL import.

```json
{
  "v": 1,
  "inputKind": "url",
  "url": "https://recipes.example/lemon",
  "page": { "title": "Lemon tart", "jsonLd": [] }
}
```

| Input | Meaning |
|---|---|
| `inputKind` | `text`, `prompt`, `url`, `audio`, `image` or `video`. The client describes the primary input. A share can include more parts. |
| `intent` | Defaults to `extract`. The client sends `generate` explicitly when requesting a new recipe. |
| `text`, `note` | Separate `user_text` rows. Text and prompt captures require at least one nonblank value. |
| `url`, `page` | A URL capture needs a URL unless it supersedes another capture. The optional snapshot carries `title`, `description`, `author`, `canonicalUrl`, `jsonLd` (strings) and `mainText`. The server scrubs these fields before persistence. |
| `files` | Each descriptor carries a zero-based `ordinal`, a `role` and optional `mimeType` and `filename`. When supplied, descriptors must agree with the uploaded parts. Media input kinds need at least one matching part. The server checks MIME types, file signatures, counts and the total size limit. |
| `supersedesId` | Optional UUID of a failed capture or one needing input (§8.4). |

A new upload returns **202** with a queued `CaptureSummary`. A replay returns **200**
with the existing summary. The summary includes `runNo`, `draftVersion`, `sourceKind`,
`reasonCode`, `duplicateRecipeId` and `supersedesId`. Use the detail route for the draft
and the evidence route for source material. Invalid metadata returns 400, an oversized
upload returns 413 and unsupported file content returns 422.

Golden requests for tagged versions should cover a distilled caption, a JSON-LD page,
a photo and a text share. Keep example data synthetic or scrubbed.

## 10. AI layer

An instance starts with both model selectors off. Complete structured
website imports and manual recipes can bypass inference entirely.
[Provider profiles](../../apps/server/src/infra/config/ai-profiles.ts) define
model defaults and endpoint choices. Configuration validates required
credentials before serving requests. The live capability response reflects
the selected adapters, including limits on ordered images.

| Boundary | Responsibility |
| --- | --- |
| `AiPort` | Recipe extraction and generation. Select text or vision from the available evidence. |
| `FridgeVisionPort` | One image to a reviewable food list. Keep the image out of the recipe library. |
| `TranscriptionPort` | Audio to text. The speech provider can differ from the recipe provider. |

Adapters own SDK calls and validate output before handing it to domain code.
Schema mode asks for structured output. JSON repair mode allows one targeted
repair request for recipe extraction. The worker checks image count and
attempt ownership before requesting a recipe. A second vision model can
handle invalid output or unreadable writing. Provider quota errors never
trigger a switch to another model.

The ports return recipes, transcripts and fridge contents directly. There is
no local price list, spending check or write to an accounting table. Provider
accounts handle billing and quotas. Older imports with retired reasons remain
readable and can be retried. See [AI and speech](../ai.md#upgrading).

Local adapter tests use controlled responses. Model quality evaluation is
separate. Public fixtures can test schema validity, ingredient quantities,
units and numbers unsupported by evidence. Any private evaluation corpus
stays outside version control. Live provider evaluation requires an explicitly
chosen account and appropriate inputs.

## 11. Deployment and operations

### 11.1 Images

The [Dockerfile](../../apps/server/Dockerfile) builds the Expo web export,
server and production dependencies in separate stages. The runtime includes
the CLI, server, web files, Sharp and FFmpeg and runs as an unprivileged user.
The migrator is a separate build target. A restricted Docker context keeps
runtime data, environment files and private research outside the build.

### 11.2 Compose services

The [stack](../../deploy/compose.yaml) builds from the checked-out revision.
The [root helper](../../forkcast) uses the same Compose project on each run
and initializes only missing configuration.

| Service | Responsibility |
| --- | --- |
| `postgres` | PostgreSQL 18 with a named data volume and a readiness check |
| `migrate` | After database readiness, deploy schema migrations, then apply pending catalog and search updates. Exit successfully before runtime startup. |
| `forkcast` | API, web app and workers with a named media volume. Publish only the configured host binding. |

### 11.3 Recovery and network access

The [operations guide](../self-hosting.md) covers external HTTPS termination,
device access, configuration, updates and restore. Backups are explicit.
The helper writes a custom-format database dump and a media archive, checks
both listings and marks the directory complete. The owner handles retention,
off-host copies and the separate environment file. There is no automatic
pre-migration snapshot. Restore on fresh volumes before starting the runtime.

### 11.4 Hardware profiles

The stack needs a Docker host capable of building both applications, running
PostgreSQL and processing media. Sizing depends on the workload. No hardware
floor has been validated for small boards. A registry release, automated
backup scheduling, proxy profiles and local inference containers remain
possible extensions.

## 12. Distribution of the mobile app

| Item | Choice |
|---|---|
| Dev | `expo run:ios --device` with `appleTeamId` from env (local only, via `app.config.ts`). A dev client, because the share extension does not run in Expo Go |
| IPA | Tag-triggered GitHub Actions macOS job: `expo prebuild`, pods, `xcodebuild archive` with signing disabled, zip `Payload/` → `Forkcast-vX.Y.Z.ipa`. Use the runner image whose Xcode meets the SDK 58 minimum (Xcode 27 matches the spike device) *(verify)*. Fallback: `scripts/release-ios.sh` on the Mac |
| Entitlements risk (spike **S-IPA**, first) | **Mostly cleared 2026-12-05** (on-device sideload test). SideStore renames the bundle id with a team-id suffix and expo-share-intent hardcodes the group name, so the first install delivered nothing. Working setup: ad-hoc signing with embedded entitlements (`codesign -s - --entitlements`) on the app and the `.appex`, plus a patch of expo-share-intent (extension and module) that resolves the group at runtime (`ALTAppGroups`, then `group.<host bundle id>`, then the configured name). SideStore option "Register App ID for each extension". Instagram, a photo, and Instagram after a manual Refresh all reached the server. Still open: refresh after a real 7-day expiry. The patch must become a versioned patch or an upstream PR before v1 |
| Free-account budget | 3 active sideloaded apps, and the store app (SideStore or AltStore) is one of them: Forkcast + store = 2 of 3, leaving 1. App IDs: Forkcast uses 2 (app + one extension) of 10 per 7 days, plus whatever the store app registers *(verify)*. A reinstall under a changed bundle id uses more. No other extensions |
| Refresh prerequisite | AltStore needs AltServer on a computer on the same network; SideStore needs its pairing file and on-device VPN. S-IPA times the full first install on a clean device, and the user setup guide documents it, because it is the real onboarding cost. **Setup guide choice:** SideStore is the primary path (installer and pairing once from a computer; afterwards a weekly Refresh with the loopback VPN on only during the refresh, no computer). AltStore is the alternative for users with an always-on computer on the same network. An expired app keeps all data on the server; a Refresh restores it |
| AltStore/SideStore source | `store.json`, generated from release metadata, hosted on GitHub Pages at a stable URL, newest first. **`appPermissions` are extracted from the built IPA**, because AltStore refuses installs on a mismatch. `size`/`downloadURL` come from the release asset |
| Android (open decision 18) | `expo prebuild` + `./gradlew assembleRelease`, signed with a **stable project keystore** (open decision 16). R8 keep rules. APK attached to the release; Obtainium can track it |
| ATS and cleartext | Release builds drop `NSAllowsArbitraryLoads`, keep `NSAllowsLocalNetworking` and a localized `NSLocalNetworkUsageDescription`. Android cleartext off by default (open decision 8) |
| Versioning | One repo version `vX.Y.Z`. `scripts/release` syncs package.json, the app version, the iOS build number and the Android `versionCode` |
| OTA | None in v1 |

API compatibility policy:

| Rule | Mechanism |
|---|---|
| The server only adds within `/v1` | Review + oasdiff warn-only until a public 1.0 |
| Old apps can always upload | Frozen capture contract + golden-request test (§6.3); request objects strip unknown keys |
| Old apps survive new values | Open enums on the client (§6.3) |
| The client knows the server | `GET /v1/meta`: `serverVersion`, integer `apiVersion`, `minClientVersion`, `instanceId`, `publicUrl` |
| Skew handling | Client below `minClientVersion`: a blocking "update the app" screen for the UI, while the outbox keeps draining. Server older than the client: a banner, and features hide behind `apiVersion` |
| Breaking change | Written at the public 1.0 (a `/v2` next to `/v1`) |

## 13. Testing strategy

| Layer | Tool | Scope | Where |
|---|---|---|---|
| Shared package (`@forkcast/core`) | Vitest (Node) | Parser, conversions, JSON-LD mapper, distiller, scrubber, URL normalisers, guardrails, transition table (exhaustive), timers | Local (affected) + CI |
| Server unit | Vitest `*.test.ts` | Domain rules, adapters with fakes per port, job handlers as plain functions | Local (affected) + CI |
| Server integration | Vitest `*.integration.test.ts`, `buildTestApp()` + `app.inject`, real Postgres | Routes: HTTP in, JSON and DB state out. One test DB, sequential. An advisory-lock guard refuses a second concurrent run against the same DB | CI or VPS only |
| Queue | Real pg-boss in a test schema | Enqueue in the transaction; a rolled-back transaction leaves no job; `stately` singleton behaviour | CI |
| Contract | Vitest | Auth-coverage walk of the route table, idempotency matrix (§9.6), multipart contract test, golden capture requests, `schema-invariants`, storage reconcile | CI |
| Architecture guards | `tooling/guards` | Capture source dependencies, provider SDK isolation, platform-neutral `core`, every route declares auth, no `z.strictObject` on requests, no `@expo/ui` outside `src/ui`, no private paths | Local + CI |
| Client components | jest-expo + Testing Library RN | Editor form, pairing, share mapping, outbox transitions (in-memory driver), unpaired rows, resend pre-check | CI |
| Device | `docs/qa/device-checklist.md` | Instagram (caption over Wi-Fi and mobile data), Safari, Photos, several photos, video, cold and warm start, airplane mode, share before pairing, AltStore refresh, re-pair, local notifications | Manual per release |
| Capture quality | `eval/` L0 and L2 (§10) | Prompt and model changes | L0 in CI, L2 by explicit request |
| Ops | Restore drill | Dump → restore → `storage check` → row counts | Manual before v1 release |

Deferred until a real regression gets past these layers: L1 cassettes, Playwright web E2E,
Maestro native E2E, a CI backup-restore job.

Fixtures: sanitized spike pages (an Instagram `og:description` page with the viewer data
removed, the Marmiton JSON-LD page). Local runs stay scoped to changed packages; full suites
run in CI or on the VPS.

## 14. Agent-oriented development workflow

| Element | Content |
|---|---|
| Instructions | Root `AGENTS.md` (~100 lines, one source per rule). `CLAUDE.md` = `@AGENTS.md`. Short `apps/server/AGENTS.md` and `apps/client/AGENTS.md`, where the client file keeps the "Expo changed: read the SDK 58 versioned docs" rule. Path-scoped rules in `.claude/rules/` (module anatomy, adapters, Prisma schema, comments policy), in Forkcast's own words |
| Decisions | §16 is the decision log. A `docs/adr/NNNN-title.md` is written only when a decision is reversed or deviates from PRODUCT.md or the reference architecture (first one: the contracts approach, open decision 19) |
| Feature specs | `docs/features/<name>.md`: status, scope, acceptance checks, `[NEEDS CLARIFICATION]` blocks that stop the build, delivery log. After delivery the code is the truth |
| Exemplars | The first complete module (`capture` from the v0 slice, then `recipes`) becomes the template module. Agents name the file they mirror |
| One command | `pnpm check` runs Biome, package type checks, both Knip passes and unit tests. Integration tests run in CI. |
| Guardrails | Biome boundaries, `tooling/guards`, `.githooks/pre-commit` (gitleaks + private-path guard), `.githooks/pre-push` (`pnpm check`), a `.claude/settings.json` deny list (force-push, `reset --hard`, `.env*` reads, migrate and seed commands), and a dependency rule: ask first, use `expo install` for Expo packages |
| Skills and agents | `new-route`, `new-capture-source`. A read-only `module-auditor` ("file:line or it did not happen") |
| Conventions | Comments only for footguns, `TODO(issue)` and legal headers. No decision ids in code. Factories over classes |
| CI | `ci.yml` requires `fast` (static checks and repository hygiene), `test-server` (unit tests, migrations and integration tests) and `docker-smoke` (a fresh instance and a backup). The `ci-status` job requires all three to pass. |

The repository includes a single environment template at `deploy/.env.example`.
Keep real credentials, local capture experiments (`spikes/`), research notes and
private evaluation corpora out of Git. The pre-commit hook scans staged changes
with Gitleaks and checks paths and private names. CI runs both checks on checkout.

## 15. Roadmap mapping

Spikes end with a note in `spikes/` and, when relevant, an ADR. S-IPA runs first; the others
run when the step that needs them starts.

| Spike | Question | Blocks |
|---|---|---|
| **S-IPA** | Tag → unsigned IPA → SideStore/AltStore install → the share extension still works → refresh after 7 days. Includes the store-app slot, the AltServer or SideStore pairing/VPN prerequisite, and a timed first install on a clean device. **Core passed 2026-12-05** (local IPA, SideStore, runtime app-group patch, manual Refresh); open: tag/CI build, 7-day expiry, timed clean install | iOS distribution decision |
| S-PGB | pg-boss `fromPrisma(tx)` with Prisma + adapter-pg; Prisma ignores the `pgboss` schema; `stately` + `singletonKey` behaviour | Jobs design (v0) |
| S-SHARE | `+native-intent` launch URL format; cold and warm start; cookie-less phone fetch: no `Cookie` header reaches a test server, **and** the fetch still returns `og:description` with the full caption on ≥ 5 Reels, over Wi-Fi and mobile data; readability + linkedom on Hermes | Share flow, privacy (v0); freeze of §9.8 |
| S-UP | SDK 58 `File` as a streamed `FormData` part; a 150 MB upload over mobile data | Outbox file handling |
| S-NOTIF | Local notifications on a free Apple ID without `aps-environment` | Cooking timers |
| S-WEB | Uniwind + `@expo/ui` + NativeTabs fallback on the web export; `web.output: single` served by Fastify | Web client (only if scheduled) |

Feature specs (§14) are written by the lead agent and approved by the owner before their
step starts: `skeleton` (step 1); `pairing`, `capture-v0` (§8.8, §9.8, golden fixtures) and
`editor-v0` (before step 2); `library` and `catalog-seed` (step 3); `capture-sources`
(step 4); `release` (step 5).

v1 build order. A step ends when its **Done when** list holds. *Agent* checks run in CI or
by an agent; *owner* checks need the device or the host.
1. **Hygiene + skeleton + S-IPA.** Repo hygiene (§14), pnpm, Turbo, Biome, knip, tsconfig,
   guards, `fast` CI + aggregator, compose (postgres, migrate, forkcast), AGENTS.md, the
   Prisma and pnpm-linker decisions.
   Done when (agent): `pnpm check` is green on a clean clone; `docker compose up` runs
   `migrate` to exit 0 and `/health/ready` answers 200; each guard fails on its seeded
   violation fixture; the auth walk passes over `meta` and `health`; `ci-status` is green on
   a PR; gitleaks and the private-path guard pass on the whole tree. (owner): the S-IPA note
   is filed with its outcome and first-install time; the "blocks step 1" decisions (§16.2)
   are settled; the Prisma and linker choices are recorded.
2. **Foundation** (owner, 2026-12-05: the base before capture). Pairing and device auth,
   the recipe contract, the catalog and recipe-core migration with the v0 seed and a dev
   recipe seed, the recipe CRUD API, and the Library and Recipe screens. Spec and Done-when
   list: `docs/features/foundation.md`. The capture slice below becomes the next step and
   reuses this foundation.
2b. **v0 capture slice.** iOS share (and in-app text) → outbox → `PUT /v1/captures` with a
   device token from `forkcast pair` → one `capture` job → JSON-LD mapper or one LLM extract
   → draft → minimal editor → commit → recipe list. Catalog tables from the first migration
   with the v0 seed (§8.2); lines keep `raw_text` plus an optional `ingredient_id`.
   Done when (agent): integration tests replay spike-shaped requests (Instagram
   `og:description`, photo, Marmiton JSON-LD, text) through `PUT` → job (fake `AiPort`) →
   `draft_ready` → commit → `GET /v1/recipes`; the §9.6 matrix passes, including a replayed
   large body; golden fixtures exist for each v0 input kind; jest-expo covers outbox
   transitions, shares before pairing and the resend pre-check. (owner): device checklist for
   Instagram, Safari, Photos and in-app text, cold and warm start, airplane mode; S-SHARE and
   S-PGB notes filed.
   Then a tuning period on real shares, to tune the draft shape, editor flags and matcher
   thresholds. It ends when: ≥ 30 real shares across Instagram, web, photo and text are
   processed; ≥ 15 are exported to `corpus-private`; an L2 smoke run shows schema validity
   100 %, ingredient recall ≥ 0.9 on JSON-LD cases and ≥ 0.8 on caption cases, and a
   hallucinated-number rate ≤ 2 %. These are starting thresholds *(inference)*; the owner may
   change them in the `capture-v0` spec.
3. **Library and catalog.** Recipe detail with scaling, search (FTS + cross-language),
   tags (incl. season), collections, cook log, trash; full seed, provisional review, merge;
   adoption plumbing (`scope`); `forkcast catalog ingest`.
   Done when (agent): integration tests cover every recipe filter, cursor paging and
   cross-language search ("poulet" finds an English chicken recipe); scaling unit tests
   pass; merge re-points lines and aliases; the full seed passes its schema and key checks;
   one recipe ingested with `forkcast catalog ingest` is found with `scope=catalog` and
   adopted, and the copy keeps `source_recipe_id`.
4. **Remaining capture.** Prompt, image, voice, Instagram caption, screen recording,
   superseding captures and manual commit; retention and asset GC crons; Diagnostics.
   Done when (agent): each source has L0 fixtures and an integration test from `PUT` to
   `draft_ready`; the supersede and manual-commit transitions are tested; a GC test shows an
   expired reference's blob deleted after the grace period; an L2 report over the ~30-case
   suite is committed to `eval/reports`, and decision 5 is confirmed or switched. (owner):
   device checklist for voice, screen recording and several photos.
5. **Distribution and ops hardening.** Release workflow, store.json, backup and the restore
   drill, Caddy/Tailscale profiles, setup guide.
   Done when (agent): a tag produces the images, the IPA, store.json and the GitHub release.
   (owner): install from the source on a clean device and refresh once; the restore drill
   log is filed; the setup guide is followed end to end on the chosen host. The capture
   contract (§9.8) is frozen at the first tagged IPA at the latest.
6. **Android and web** as open decision 18 settles. Done when: web → S-WEB note, `web-build`
   stage and `session` routes with their integration tests; Android → device checklist on a
   phone.
7. Basic cooking mode (stretch, after S-NOTIF). Done when (owner): step timers fire with the
   app in the background.

| Area | v1 | Deferred (phase) |
|---|---|---|
| Server core | Fastify base, env, errors, default-deny auth, CLI pairing, devices (CLI and native), `/v1/meta`, health, rate limit, route definitions in `core` | Passkeys, scopes, Better Auth |
| Catalog | Units, ingredients, aliases (FR/EN; FI per open decision 13), conversions, categories, ~300-500 seed, provisional review, merge, `catalog ingest` CLI (one recipe end to end) | Packages, seasonality data, external refs, OFF/Fineli/Ciqual ingestion, nutrition, pgvector, refresh cron (v2) |
| Library | Recipes CRUD, scaling, search, tags incl. season, collections, cook log, trash, adoption plumbing | Catalog feeding: datasets, crawler, web search (open in PRODUCT) |
| Capture | Sources text, prompt, url/web, image, voice, `social.instagram` caption, `video`; superseding captures and manual commit. JSON-LD mapper, rules parser, matcher, guardrails, scrubber, idempotent PUT, polling, retry, commit, provenance, retention | yt-dlp binary + TikTok/YouTube sources, frame sampling (v1.1); Gemini direct-YouTube, OCR engines, headless browser, SSE, resumable uploads, translation |
| AI | Provider presets, model and speech ports, mocked HTTP tests | Quality evaluations with a reference corpus, embeddings |
| Client | Onboarding and pairing, library, recipe detail with scaling, full-screen import, drafts inbox, editor, settings, devices, diagnostics, FR/EN, SQLite outbox, read cache | Large-screen planning, live speech preview, iPad, widgets, push, OTA, background uploads, multi-server |
| Ops | Docker source build with the web client, CLI pairing, explicit backups, recovery instructions, file secrets | Published images, managed HTTPS and scheduled backups |
| Distribution | Release workflow, unsigned IPA, store.json, version sync | release-please, self-hosted OTA |
| v2 | Shopping preview, manual prices and pack counts | Planner, pantry, leftovers, seasonality and responsive planning UI |
| v3 | S-kaupat provider adapter | Cost and waste optimization, ingredient chaining (`pack_allocation`) |
| Later | - | Calendar link, purchase-history pantry, browser extension, email-in capture |

## 16. Decisions log and open decisions

### 16.1 Decisions log

Status: **decided** = fixed in PRODUCT.md or by the brief. **proposed** = chosen here.

**Gate:** the proposed decisions D3-D30 are accepted as a block when step 1 starts, unless
the user objects before then. Agents treat accepted decisions as decided. Reopening one
afterwards needs an ADR (§14).

**Provisional by design (user, 2026-12-05):** many proposed decisions - not only AI ones -
will be re-judged when the step that needs them starts (e.g. transcription, video, catalog
sources, hosting). Before implementing a step, re-check the decisions it depends on against
what was learned so far; record changes as ADRs.

| # | Decision | Status | Rationale |
|---|---|---|---|
| D1 | TypeScript + Fastify backend following the reference patterns, reimplemented | decided | PRODUCT §5 |
| D2 | Expo SDK 58 universal client; native share extension (expo-share-intent); unsigned IPA + AltStore/SideStore; APK | decided (release scope: open decision 18) | Step 0 spikes |
| D3 | Revocable device tokens with CLI code issuance | Revised by D42 | A paired device can manage the cookbook and revoke itself. The web owner password proposal is superseded. |
| D4 | pnpm 12 + Turborepo + Biome + knip; TS 6.0 exact; Node 26 LTS | proposed | Engines of Prisma, Vitest, Expo 58 and pg-boss accept Node 26; starting on the older LTS would only add a migration |
| D5 | `apps/{server,client}` + one `packages/core` with subpath exports; seed under the server; outbox in the client | proposed | One developer: split packages only when a boundary hurts |
| D6 | One image, `FORKCAST_ROLE=all` by default; optional split | proposed | Smallest footprint; in-memory rate limit |
| D7 | Postgres-only: pg-boss 12, row as source of truth, transactional enqueue, pg-boss owns retries (`stately` + `singletonKey`), CAS status writes, queues `capture` / `capture-heavy` / `maintenance` | proposed | No Redis; one retry owner avoids double runs; the heavy queue keeps screen recordings from blocking quick captures |
| D8 | Zod 4 route definitions in `core/contracts`, inferred on both ends; OpenAPI as docs only; JSON Schema for LLMs | proposed (open decision 19) | One TS repo, one consumer: no codegen step, no generated-file conflicts, no TS-5-only codegen tool |
| D9 | Enums as text + CHECK + `as const` maps; open enums on the client | proposed | Visible to non-TS tools; cheap additions; old apps survive new values |
| D10 | Idempotent `PUT /v1/captures/{clientUuid}`: replay check before reading the body, insert `ON CONFLICT DO NOTHING` after streaming; commit under row lock with `draftVersion` | proposed | The spike observed duplicate sends; no `receiving` state or input hash to keep consistent |
| D11 | Polling for progress in v1; SSE later as an additive `/v1/events` | proposed | Robust to iOS suspension |
| D12 | Storage port: local default, S3 optional; uploads through the API; content-addressed blobs with reference-based GC | proposed | No presigned-PUT dependency; TTLs on references cannot delete live blobs |
| D13 | No Python in v1; video download in v1.1 via the standalone yt-dlp binary in the main image | proposed | The sidecar would serve no v1 source |
| D14 | Privacy deny by default: cookie-less phone fetch, distilled fields only, no HTML, scrubber, `tmp/` out of backups | proposed | The viewer-account leak (spike) also applies to non-social logged-in sites and the Safari DOM |
| D15 | Deterministic-first conversion, LLM guardrails, three-state `qtyOrigin`; servings estimated from evidence, never from headcount | proposed | Enforces "estimate and flag"; headcount is a planning input |
| D16 | Tiered matcher and catalog writes at commit | Revised by D38 | See [ADR 0004](../adr/0004-explicit-ingredient-memory.md). |
| D17 | AI SDK behind ports | Revised by D41 | Keep service configuration and provider billing separate. |
| D18 | PostgreSQL 18; Prisma exact pin (8 if GA before the first migration, else 7 then 8 within v1); SQL escape hatches + schema-invariants test; no pgvector in v1 | **decided 2026-12-05: Prisma 7.10.1** (`@prisma/client` and `@prisma/adapter-pg` the same version) | Prisma 8 was still at `8.0.0-rc.40` on the registry, not GA, when the first migration was written. Move to 8 inside v1, before real data exists |
| D31 | pnpm linker (`isolated` or `hoisted`) | **decided 2026-12-05: `isolated`** (the pnpm default) | The client skeleton bundles with Metro on the isolated linker for web, iOS and Android (`expo export`), resolving `@forkcast/core` source and its `zod` dependency through the workspace symlink. Expo 58 configures Metro for monorepos; `metro.config.js` exists only to add Uniwind (`withUniwindConfig`) over the default config. `nodeLinker: hoisted` stays the fallback if a native library later fails to resolve |
| D19 | Draft in `capture.draft`; recipe rows only after commit; single recipe table with `scope`; provenance copied to `recipe_provenance` | proposed | No half-recipes; PRODUCT §4.1 provenance outlives the capture |
| D20 | i18next with typed resources (not Lingui) | proposed | No Metro macros |
| D21 | HeroUI Native content components behind `src/ui` wrappers + Expo Router native chrome; `@expo/ui` behind wrappers; own primitives for the gaps | **reversed 2026-12-05 by ADR 0002** (was: own primitives, no HeroUI Native) | Owner wants a complete component library; Liquid Glass stays native; web needs `.web.tsx` fallbacks until upstream #552 is fixed |
| D32 | Visual direction "proposition 1" (olive / mint / coral / mustard, SF Pro Rounded titles, glass only on floating chrome), light and dark | **decided 2026-12-05** (owner, after the clickable prototype) | Tokens and screen patterns in `docs/design/visual-direction.md` |
| D33 | Mobile capture and editing use full-screen navigation. | **decided 2026-12-21** (ADR 0003) | Owner feedback from using the app on iPhone. The keyboard and primary action need room on the same screen. |
| D34 | Typed capture sources and an explicit registry for URL acquisition (§9.2) | **decided 2026-12-27** | A link, text and photos can belong to one recipe. Select a specialist for the URL and process companion parts independently. One shared conversion path owns the draft. |
| D35 | [Shopping and recipe costs](../features/shopping.md) use canonical ingredient ids, explicit product choices and dated store offers | Implemented 2026-12-27 for the shopping preview | Whole packs round after aggregation. The first adapter reads public S-kaupat prices on demand. Price choices and the active list stay local to the device and server instance. Synchronization and the planner remain open. |
| D36 | [Device preferences and branch selection](../features/settings.md) | Implemented 2026-12-27 | Keep device preferences separate from shopping data. Scope prices to the server instance, provider and physical store. Preserve the shared list across switches. The S-kaupat directory resolves branch identities and positions on demand. Other stores support local quotes. |
| D37 | [Fridge search](../features/fridge-search.md) | Implemented 2026-12-27 | The vision adapter proposes foods for review. A separate deterministic matcher ranks personal recipes using the reviewed list, catalog and shopping conversions. The list is temporary. Reuse in meal planning remains open. |
| D38 | [Ingredient identity and personal names](../features/ingredients.md) | Implemented 2026-12-27 | A manual choice belongs to the recipe. A separate confirmation writes a reusable name or food. Explicit variants have distinct ids and product choices. |
| D39 | [Partial quotes and store suggestions](../features/shopping.md) | Implemented 2026-12-27 | A name match requires an explicit selection. A local quantity estimate belongs to a single line and serving count. Usage and checkout totals remain separate. |
| D40 | [Saved ingredient links](../features/ingredients.md#reading-saved-recipes) and [purchase units](../features/shopping.md#money-and-units) | Implemented 2026-12-27 | Refine automatic links only to unique unlocked direct variants at read time. Compare offers across the full measured demand for each ingredient. Round combined purchases to the sale unit independently of the price basis. |
| D41 | [Optional AI, provider-managed billing](../adr/0005-self-hosted-defaults.md) | Implemented 2026-12-28 | Owners select the services. Forkcast neither calculates API prices nor enforces spending limits. |
| D42 | [Source-built Compose stack with browser pairing](../adr/0005-self-hosted-defaults.md) | Implemented 2026-12-28 | One runtime serves the web app and API. Reuse device tokens and the CLI. Keep deployment and recovery steps explicit. |
| D22 | Offline queue for captures only (SQLite outbox, native), bound to `instanceId`, auth and version errors pause instead of killing | proposed | Capture must never be lost or sent to the wrong server |
| D23 | Expo single-page web export bundled in the runtime image | Implemented 2026-12-28 | The same build supplies the API and web client. |
| D24 | Voice: record, then transcribe on the server | proposed | One pipeline; works offline |
| D25 | oasdiff warn-only until a public 1.0; frozen capture contract with golden requests; `/v1/meta` with `minClientVersion` | proposed | One consumer during heavy experimentation; the capture path is the one skew must never break |
| D26 | One-shot migration and local backups | Revised by D42 | Automatic snapshots, published images and proxy profiles remain proposals. |
| D27 | v1 catalog: 6 tables, ~300-500 LLM-drafted reviewed ingredients + USDA CC0 portions; other sources in v2 | proposed | Migrate only what v1 reads; avoids ODbL in v1 |
| D28 | Agent workflow: AGENTS.md + §16 as decision log + ADRs on reversal or deviation + feature specs + `pnpm check` + guards + deny list | proposed | One source per rule; less process for one author |
| D29 | `needs_input` is resolved by a superseding capture (`meta.supersedesId`) that inherits the old evidence; manual commit from `needs_input` or `failed` | proposed | One upload route through the outbox, so it works offline and keeps the frozen contract small; caption and transcript merge in one extraction |
| D30 | One share is one capture: up to 10 images as one recipe, 1 movie, mixed parts kept as evidence | proposed | Book pages and screenshot series are one recipe; one vision request when the provider supports the page count |

The largest risk was **S-IPA**: re-signing did break the share extension's app group, and a
runtime group-resolution patch of expo-share-intent fixed it on device (2026-12-05). D2's
iOS distribution path holds; the remaining risks are carrying that patch and the 7-day refresh.

Rejected alternatives (one line each): Yarn 4 (weaker Docker prune story); separate `api`
and `worker` services by default (memory); native Postgres enums (competing enum types,
blocking additions); a boolean `estimated` flag (cannot separate "to taste" from guesses);
201 for capture create (processing is async); returning the existing recipe on URL
duplicates (a soft pause keeps the choice and avoids duplicate requests); Lingui (Metro macro
setup); pgvector image in v1 (embedding tier
deferred); BullMQ, graphile-worker, a hand-rolled queue (§6.6); Better Auth (§6.5);
a Python media sidecar in v1 (no v1 source needs it).

### 16.2 Open decisions for the user

Numbers are stable ids; the groups say what each decision blocks.

**Resolved by the user (2026-12-05)** - these override the rows below:

| # | Resolution | Consequences |
|---|---|---|
| 1 | **Public repo from day one, AGPL-3.0** | Do the §14 repo hygiene list before the first commit; the private reference-architecture study stays out of the public repo |
| 18 | **iOS, Android and web in v1** | Web uses device pairing under D42. |
| 19 | **a) Zod route definitions shared in `core`**, OpenAPI as docs only | First ADR records the deviation from the reference architecture |
| 5 | **Original Anthropic choice superseded by D41** | Owners choose whether to enable each service. |
| 2 | **Owner's personal GitHub account** (`RedBoardDev/forkcast`) | Accepted risk: URLs are tied to the personal account |
| 20 | **`io.github.redboarddev.forkcast`** | App group `group.io.github.redboarddev.forkcast`; URL scheme `forkcast`; display name "Forkcast"; image `ghcr.io/redboarddev/forkcast`; AltStore/SideStore source `https://redboarddev.github.io/forkcast/store.json` (GitHub Pages). Extension id as expo-share-intent derives it *(verify)*. Used for the S-IPA test |
| 14 | **Not decided yet** | Keep the RPi floor in the design; decide before the S-IPA HTTPS test |
| 15 | **Local Mac for now, GitHub Actions for full suites** | Public repo: standard GitHub-hosted runners (incl. macOS) have no minute cap; limits are concurrency and job duration *(verify current limits)*. VPS reconsidered later |

**A. Blocks step 1** (settle before the skeleton starts)

| # | Decision | Options | Recommendation |
|---|---|---|---|
| 1 | Repo visibility, licence, research note | a) public from day one; b) private until v1. Licence: AGPL-3.0 / MIT / Apache-2.0 | **a + AGPL-3.0**: free macOS and arm64 CI minutes and Pages for store.json; AGPL-3.0 is common among self-hosted recipe servers. Do the §14 repo hygiene list before the first commit |
| 2 | GitHub owner and repo name | Personal account / dedicated org | A **dedicated org**: the GHCR and store.json URLs get baked into users' SideStore and should never move |
| 20 | Permanent identifiers: bundle id, app group, extension id, URL scheme, display name, GHCR path, store.json URL | Chosen with decision 2 | Bundle id from a domain the owner controls (reverse DNS + `.forkcast`), else `io.github.<owner>.forkcast`; app group `group.<bundle id>`; extension id as expo-share-intent derives it from the bundle id *(verify)*; scheme `forkcast` (already in the pairing QR); display name "Forkcast"; image `ghcr.io/<owner>/forkcast`; store.json on a custom domain served by Pages, so it survives an owner change. Fix them before S-IPA, which must test the refresh with the final ids. The spike ids (`onl.forkcast.spike`, `group.onl.forkcast.spike`, `forkcastspike`) are not reused |
| 14 | Hosting target (PRODUCT open) | RPi / home server / VPS | Keep the **RPi floor** in the design. Document the whisper profile as home-server/VPS only. Decide the actual host before the S-IPA HTTPS test |
| 15 | VPS for full test suites | Use an existing VPS / CI only | **VPS + CI**: integration tests and L2 eval off the Mac, plus a real HTTPS endpoint for S-IPA |
| 19 | API contract approach (deviation from the reference architecture) | a) Zod route definitions shared in `core`, types inferred on both ends, OpenAPI as docs. b) The reference chain: Zod → committed OpenAPI → openapi-typescript → openapi-fetch, freshness gate | **a**. The reference chain serves several client audiences; Forkcast has one, in the same repo. `openapi-typescript` 7.13 declares a peer of TS ^5 while Forkcast pins TS 6. Record the outcome in the first ADR |

**B. Blocks the v0 slice** (settle before step 2)

| # | Decision | Options | Recommendation |
|---|---|---|---|
| 5 | Default provider | Historical proposal | Resolved in D41. Both services start off. |
| 18 | v1 release platforms | Historical proposal | Resolved above. Browser access uses the shared device flow. |

**C. Later; the recommendation applies unless the user objects**

| # | Decision | Options | Recommendation |
|---|---|---|---|
| 3 | Raw audio and video retention | 0 days (delete after acquire) / 7 days / 30 days | **7 days**, configurable. Pages never arrive as HTML; source images and provenance text stay with the recipe |
| 4 | Owner setup | Historical proposal | Superseded by CLI code issuance and device pairing under D42. |
| 6 | Server-side social video | a) caption + shared screen recording only; b) + yt-dlp binary for YouTube/TikTok (no cookies); c) + Instagram cookies (throwaway account, ToS risk) | **a in v1, b in v1.1** with the TikTok/YouTube sources. c only as documented owner risk, later |
| 7 | Max upload size | 100 / 200 / 500 MB | **200 MB**, configurable, published in `/v1/meta` |
| 8 | Plain HTTP for self-hosters | a) HTTPS required in release builds (LAN via Tailscale); b) also allow arbitrary HTTP | **a**. Keep `NSAllowsLocalNetworking` as best effort and warn in-app on HTTP |
| 9 | Where IPAs are built | GitHub macOS runner / local script on the Mac | **GitHub runner if the repo is public**, local script otherwise |
| 10 | Prompt-mode recipes in the library | a) allowed with an `ai_generated` badge + estimated flags; b) only after confirming each estimate | **a**: consistent with the decided "estimate and flag" rule |
| 11 | Cook log (cooked N times, rating, note) in v1 | Yes / no | **Yes**: cheap, and it feeds the v2 planner |
| 12 | Ingredient line display | `raw_text` / catalog label in the UI language / both | **`raw_text`**, with the linked label as a chip |
| 13 | v1 catalog size and FI aliases | ~300-500 / ~1,000 ingredients. FI aliases: full / top items / v3 only | **~300-500 core** (LLM draft + review, USDA portions), full FR/EN, **FI for the top ~300**. Decide on Open Food Facts (ODbL share-alike on the data package) in v2 after a short legal reading |
| 16 | Android keystore custody (if Android ships in v1) | Owner offline backup + CI secret / CI secret only | **Offline backup + CI secret**: losing it forces every user to reinstall |
| 17 | iPad support in v1 | `supportsTablet: false` / true | **false** |

---

## Revision history

### Round 1 (2026-12-05): critiques from devils-advocate (DA) and integration-security (IS)

| Point | Outcome | Notes |
|---|---|---|
| DA1 thin slice | Applied | v0 thin slice is step 2 of the build order (§15) |
| DA2 web/Android off the critical path | Partly applied | CLI pairing (`forkcast pair`) removes the web from the iOS path; web and Android moved last in the build order. Releasing without them changes PRODUCT's v1 row, so it is open decision 18, not applied |
| DA3 drop OpenAPI codegen | Applied as proposed, pending open decision 19 | Shared Zod route definitions; `api-client`, operationId validator and `openapi-react-query` removed; the deviation from the reference architecture goes to an ADR |
| DA4 oasdiff warn-only | Applied | Plus a frozen capture contract with golden requests (from IS4/IS7) |
| DA5 collapse queues and state machine | Mostly applied | One job per capture, no `receiving`, no `input_hash`/409, pg-boss owns retries. Kept a `capture-heavy` queue: `video_file` is in v1 and would block quick captures at concurrency 1. Merged `capture_input` into `capture_evidence`. Kept `capture_step` (UI needs it) |
| DA6 fewer packages | Applied | One `packages/core`; seed under the server; outbox in the client on expo-sqlite |
| DA7 cut the Python sidecar | Applied | yt-dlp standalone binary in v1.1 (musl/aarch64 builds to verify) |
| DA8 trim the v1 catalog | Applied | 6 tables; package, seasonality, external refs specified for v2; seed ~300-500 + USDA |
| DA9 lighter test matrix | Mostly applied | L1, Playwright, Maestro, CI backup-restore deferred; manual restore drill. Kept the advisory-lock guard: it is cheap and prevents two suites on one test DB |
| DA10 provider billing | Applied | See D41 for the current provider boundaries. |
| DA11 doc form | Partly applied | Merge narration and "Resolved" blocks removed; rationale lives in §16 with a one-line rejected-alternatives list; ADRs only on reversal or deviation. The ~400-line target is not met: the contracts added for IS1-IS12 (privacy, provenance, idempotency, lifecycle, GC, backup) need the space. No separate ADR file was created (only this file was in scope) |
| DA12 Node 26 | Applied | Engines checked on the registry; `@node-rs/argon2` fallback dropped |
| DA13 Prisma 8 timing | Applied | Decided at skeleton time (D18) |
| DA14 repo hygiene | Applied in this doc | Pre-first-commit checklist in §14; the other files are outside this revision's scope |
| DA15 store app slot and refresh prerequisites | Applied | §12 budget and S-IPA scope updated |
| IS1 privacy deny by default | Mostly applied | Cookie-less fetch, distilled fields only, `__html` removed, `tmp/` out of backups, page evidence expires, eval export filters it. Scrubber limited to emails and owner-configured identity strings: generic "identity marker" detection is not reliable enough to promise. ~~The IG session in FINDINGS came from the Shortcut's fetch~~ **Corrected in Round 2:** the two native-fetched Instagram pages show an anonymous viewer (`USER_ID "0"`), so the native fetch most likely carried no session *(inference)*; FINDINGS lines 71-72 say otherwise and are on the §14 fix list. The native fetch stays cookie-less and S-SHARE checks it |
| IS2 provenance vs retention | Applied | `recipe_provenance`; FKs `SET NULL` |
| IS3 idempotency gaps | Partly applied | Commit lock + `draftVersion` + replay 200 applied. Client `inputDigest` header and receiving-row locks rejected: removing `receiving` and `input_hash` (DA5) removes those failure modes |
| IS4 client lifecycle contract | Applied | `blocked_auth` / `blocked_version`, `instanceId` binding, re-pair confirmation shows the host, outbox drains while the UI asks for an update |
| IS5 retry ownership | Applied | pg-boss sole owner, `stately` + `singletonKey` (to verify), dead-letter consumer, CAS |
| IS6 content-addressed blobs vs TTL | Applied | Reference-based GC with a 24 h grace, reconcile command |
| IS7 skew policy | Partly applied | Strip unknown request keys, open client enums, integer `apiVersion`, expand/contract and rollback doc applied. `--fail-on WARN` rejected (oasdiff is warn-only; open enums handle it on the client). `capabilities[]` rejected: an integer level is enough for one client |
| IS8 servings vs headcount | Applied | Yield estimated from evidence or left null; headcount removed from capture |
| IS9 later entities | Partly applied | False "already support" sentence removed; v2/v3 entities specified (leftover, slot headcount, extra portions, pack allocation, package region, perishability). Adding perishability to the v1 seed rejected: no v1 reader, and re-seeding is an additive reviewed data migration |
| IS10 catalog recipe lifecycle | Applied, minimal | `target_scope`, dedup across scopes, `retired` status, `SET NULL`, `scope` search; shopping snapshots lines instead of a `line_key` |
| IS11 backup holes | Mostly applied | Dump before media, S3 warning, `.env` custody documented, pre-migrate retention and disk check, URL-change flow. Encrypted `.env` backup and a bundled restic profile rejected: the backup container cannot read the host `.env`, and the off-box copy stays documented |
| IS12 state machine | Applied | Transition table as data, CAS, discard during a job, no `receiving` |
| IS13 season filter | Applied differently | PRODUCT §4.2 keeps `season` in v1, so it maps to season tags instead of being dropped |
| IS14 auth details | Applied | Reset-password CLI, per-profile `TRUST_PROXY`, client IP in Diagnostics, per-account backoff, blast radius in D3 |
| IS15 repo hygiene | Applied in this doc | Same checklist as DA14, including the spike `config.ts` |

### Round 2 (2026-12-05): critique from completeness (C)

| Point | Outcome | Notes |
|---|---|---|
| C1 canonical recipe schema | Applied | §8.8: `Recipe`, `Group`, `Line`/`DraftLine`, `Step`, `Draft`; the `LlmRecipe`, `CommitBody`, `RecipeWrite` and `RecipeView` projections; commit delta rules |
| C2 capture wire contract | Applied | §9.8: part names, `CaptureMeta`, file rules, responses, `CaptureSummary`, enums. Frozen at the first tagged IPA, S-SHARE a prerequisite, fixtures from sanitized spike captures |
| C3 acceptance checks | Applied | "Done when" per build step, split into agent and owner checks; exit criteria for the v0 tuning period (starting thresholds, owner-adjustable); feature-spec schedule (§15) |
| C4 sort open decisions | Applied, gate adapted | §16.2 split into three groups; decision 20 (permanent identifiers) added; decision 5 now has a provisional v0 default with the eval moved to step 4. The gate uses "when step 1 starts" instead of a calendar date, because the doc has no schedule |
| C5 auth under no-web v1 | Applied by narrowing D3 | Devices may read and patch settings, merge ingredients, list devices and unpair themselves; revoking other devices and pairing codes stay session or CLI. CLI `devices list/revoke` added. Web-build stage and `session` routes appear only when web ships |
| C6 `needs_input` resolution | Applied (option b) | Superseding capture (`meta.supersedes`, D29) instead of an evidence endpoint: it reuses the outbox and the single upload route. Manual commit from `needs_input`/`failed` covers "Write it myself" |
| C7 replay of large uploads | Applied | Resend pre-check (§7.4), §9.6 note and test. The optional pre-check before a first upload is rejected: a new id has no row, and counting `attempts` before the request covers a crash mid-upload |
| C8 cookie-less Instagram caption | Applied | S-SHARE acceptance (≥ 5 Reels, Wi-Fi and mobile data); `LOGIN_WALL` degradation path in §9.2; IS1 note corrected. FINDINGS lies outside this revision's scope, so its correction is on the §14 list |
| C9 multi-image shares | Applied | One share = one capture (D30): ≤ 10 images as one recipe in one vision call, 1 movie, mixed parts as evidence. Activation rules tightened; several photos on the device checklist |
| C10 catalog ingest | Applied | `forkcast catalog ingest` (§6.1); v1 acceptance in §8.3 and step 3 |
| C11 search filters | Applied | `cuisine` (free text), `collection`, `sort`, cursor paging; a generic list envelope in §6.3 |
| C12 naming | Applied, variant | `video` is both input kind and source id (`video_file` dropped, which is simpler than keeping two names). Capture handlers are "sources" (`sources/`, `CaptureSource`, `capture.source_id`); route-folder rule added |
| C13 draft-ready UX | Mostly applied | Foreground banner, Captures badge, "keep Forkcast open" for large uploads. Local notification on draft-ready rejected: a backgrounded app is suspended and does not poll |
| C14 seed format | Applied | Seed record schemas and key rules (§8.2); v0 seed = units + ~50 ingredients; `catalog-seed` spec in step 3 |
| C15 shares before pairing | Applied | Null `instance_id`, "Waiting for server", stamped at first pairing; jest-expo test |
