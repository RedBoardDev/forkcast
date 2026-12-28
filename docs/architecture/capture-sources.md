# Add a capture source

A source turns one part of a recipe share into evidence. For an ordinary recipe
page, first try the built-in [web source](../../apps/server/src/modules/capture/v1/sources/web/acquire.ts).
Complete Schema.org recipes already work without a site-specific source.

## Decide what needs to change

| Requirement | Location |
|---|---|
| A website stores useful recipe text in a special field or needs a different acquisition rule | A URL source and its registry entry |
| Multiple URLs identify the same post or a new host should count as social | The shared [URL identity rules](../../packages/core/src/capture/url-identity.ts), used when uploading **and** saving a recipe |
| A new transport or external API | A narrow operation on the source's port, implemented by an infrastructure adapter and wired at the worker boundary |
| A new kind of input, such as a document file | Review the [wire contract](../../packages/core/src/contracts/capture.ts), client, upload validation, storage, queue, evidence and retention together |
| A new way to interpret existing ingredients or quantities | Shared conversion or domain code |

## Implement a URL source

The [recipe card example](../../apps/server/src/modules/capture/v1/sources/cards.example.test.ts)
shows how to convert a JSON-LD recipe served as plain text into structured evidence.
It exercises the HTTP reader with a fake transport and verifies that a retry reuses
the recipe without a second fetch. For a site that puts the recipe in a video
caption, see the [chapter marker example](../../apps/server/src/modules/capture/v1/sources/registry.test.ts).
Both examples run offline and stay out of the production registry.

1. Create `apps/server/src/modules/capture/v1/sources/<site>/acquire.ts`. Export a
   [`UrlSource`](../../apps/server/src/modules/capture/v1/sources/page.ts) with a stable
   identifier such as `web.cards` and an initial revision of 1. Copy only the
   `cards` object into the source. Keep its fixtures and assertions in a sibling
   test file.
2. Keep `match` pure. Parse the hostname and, when needed, the path. Return `null`
   outside the supported routes. A social fallback scores 10 and the web fallback
   scores 0. A specific site can use 100. Only the highest score wins. A tie for
   first place is a configuration error.
3. In `acquire`, inspect the snapshot. When it already contains everything needed,
   return `{ kind: "acquired" }`. The worker retains the existing evidence.
   For additional information, the reader's `fetchPage()` requests the shared URL.
   It handles the network policy and cancellation. Propagate its failure result,
   and handle the case where another part allows the import to proceed without a page.
4. Return only useful page fields. A caption, structured blocks and page text can
   coexist. The shared distiller scrubs them and creates stable evidence keys.
   Use `emptyReason` when the explanation depends on receiving no other usable input.
   An immediate `needs_input` ends acquisition, including the remaining parts.
5. Import the source and add it to `urlSources` in the
   [registry](../../apps/server/src/modules/capture/v1/sources/registry.ts).
   Keep matching, page-specific parsing and tests in the site folder.

The worker checks duplicates, guards writes by run and attempt, calls the configured providers
and converts the merged evidence into one draft. It records `sourceId` and
`sourceRev` on newly acquired page and transcript evidence. Bump the revision
when the meaning of that evidence changes. Existing evidence remains available
across retries. A recipe's public provenance uses the existing source kind and URL.

## Verify the source

Use fixtures and a fake reader. Cover the intended host and path, a similar unrelated
host, a sufficient snapshot, a missing or unusable page and a mixed share. Assert
exact evidence, including ordinals and roles. If the source returns structured data,
verify that it reaches a draft without calling the recipe model.

```sh
pnpm --filter @forkcast/server test src/modules/capture/v1/sources/cards.example.test.ts
pnpm --filter @forkcast/server test src/modules/capture/v1/sources/registry.test.ts
pnpm --filter @forkcast/server typecheck
pnpm --filter @forkcast/guards test src/capture-sources.test.ts
```

Retry and supersession with real storage and pg-boss are covered by the server's
integration suites in CI. Keep captured personal material and live credentials out
of fixtures.
