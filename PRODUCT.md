# Forkcast - Product brief

> Status: draft v0.1 (2026-12-05). Living document. Decisions marked **[decided]**,
> open points marked **[open]**. Architecture is derived from this file, not the reverse.

## 1. Vision

Forkcast is a personal, self-hosted cookbook that removes the friction of saving a recipe
and then puts that library to work: planning the week, building an optimized shopping list,
and wasting nothing.

It is open source, but built first for one household: its author, living in Finland, using
an iPhone, cooking a lot of improvised meals and saving recipes seen on Instagram and the web.

### Problems it solves

1. **"This was really good, I want to keep it" - but there is nowhere to put it.**
   Improvised dinners, a friend's recipe told orally, a Reel seen in passing: they are lost
   because saving them takes too long.
2. **A library is only useful if it is used.** Saved recipes are forgotten; planning the week
   is repetitive, and a small personal library makes the plan monotonous.
3. **Shopping is wasteful and expensive.** A recipe needs 300 g of chicken, the shop sells
   600 g packs, the rest ends in the bin. Some ingredients (e.g. duck) are hard to find or
   expensive in Finland.

## 2. Principles

- **Capture in seconds, refine later.** The capture moment must be near-frictionless.
- **The ingredient is the core entity, not the recipe.** Scaling, shopping aggregation,
  pantry, prices and waste reduction all require normalized ingredients linked to a
  canonical catalog (units, density, seasonality, store package sizes). **[decided]**
- **One generic capture engine.** Every source is an adapter feeding the same pipeline;
  adding a source must never require refactoring the pipeline. **[decided]**
- **Smart ≠ all-LLM.** LLMs extract, normalize and explain; planning is a deterministic,
  testable optimizer over explicit constraints.
- **Store integrations are pluggable adapters**, never a foundation the product cannot
  live without.
- **Self-host friendly**: one household per instance, simple deployment.

## 3. Users and context

- **Self-hosted, single household per instance.** **[decided]** Open source so others can
  run their own instance (comparable positioning to Mealie / Tandoor, with stronger capture
  and planning).
- Primary device: **iPhone**. Planning may also happen on a larger screen.
- No paid Apple Developer account (no App Store, no TestFlight). **[decided]**
- **Single user per instance, no multi-account.** **[decided]** Whoever wants it self-hosts
  their own instance. Household size is expressed as a per-day headcount ("alone tonight,
  two tomorrow"), not as user accounts. A single-use code pairs each phone or browser with
  a revocable device token.

## 4. Pillars

### 4.1 Capture engine (v1 core)

Every source follows the same review flow.

```
source input → acquisition (adapter) → evidence → conversion to the canonical
recipe model → editor (user reviews/edits) → "Create" → saved recipe
```

Sources (adapters):

| Source                                                | Notes                                                                 |
| ----------------------------------------------------- | --------------------------------------------------------------------- |
| Free text / paste                                     | Baseline                                                              |
| Image(s)                                              | Photo of a book page, screenshot, handwritten note (OCR / vision)     |
| Website URL                                           | schema.org Recipe first, then content extraction                      |
| Social video (Instagram first, then TikTok, YouTube…) | Caption + audio transcription + visual evidence                       |
| **Voice**                                             | **Key novelty.** Dictate an improvised recipe or one told by a friend |
| **Prompt**                                            | **Key novelty.** "Pasta, garlic, lemon, parmesan, about 15 min…"      |

Rules:

- **Missing information is completed and flagged** **[decided]**: the AI estimates missing
  quantities/times and marks them as _estimated_ in the editor, so the recipe remains usable
  for scaling and shopping. Literal source wording is preserved.
- Provenance (source, URL, original text/transcript) is kept with each recipe.
- Extraction runs asynchronously; the user lands in the editor when the draft is ready.

#### Client platform and capture channel [decided, Step 0 done]

The Shortcut and native share prototypes were tested on device on 2026-12-05.

- **Client: one Expo universal app (Expo SDK 58, Expo Router) for iOS, Android and web.**
  The web build is served by the Forkcast server for large-screen planning.
- **Capture: native Share Extension** (validated with `expo-share-intent` on a free Apple ID)
  and Android share target. The app fetches shared URLs **from the phone** and sends the page
  along with the share, so Instagram captions and website JSON-LD arrive without server-side
  scraping.
- **Distribution without a paid Apple account**, like Nuvio: unsigned IPA in GitHub releases
  - an AltStore/SideStore source (`store.json`) that handles updates and the 7-day re-signing;
    APK for Android; Xcode install for development. Validated on device: SideStore re-signs the
    IPA and the share extension works (Instagram, photo, after Refresh) once expo-share-intent
    resolves the renamed app group at runtime (patch to carry).
- **First-run setup** should take two commands. Start the server and generate a
  one-time pairing code. Enter it in the browser or open the pairing link in the
  native app. Use HTTPS for remote access. QR scanning is a possible shortcut.
- Capture API requirements learned from the spikes: client-generated capture id
  (idempotency; duplicate sends observed), multipart with several files (images, videos),
  fetched page HTML; normalize URLs for dedup (Instagram adds a random tracking parameter).
- Rejected: PWA + iOS Shortcut (works, but setup judged too complex), Telegram bot,
  Capacitor, Compose Multiplatform (web in beta, no TypeScript sharing).
- Constraints of the free Apple ID: 3 sideloaded apps, extensions consume App IDs, no push
  notifications (local notifications to verify).

### 4.2 Library (v1 core)

- Personal recipes: search, filters (time, ingredients, season, tags, cuisine), collections.
- [Search with a fridge photo](docs/features/fridge-search.md). Review estimated foods and
  quantities, mark priorities and find recipes for the selected number of servings.
- Recipe detail with serving scaling.
- **[open]** ratings / "cooked N times" / personal notes per cooking - useful signals for the
  planner.

### 4.3 Global recipe catalog (v1 foundation, grows over time)

Goal: the planner must not be limited to the personal library, especially at the start.
Catalog recipes are distinct from personal ones until the user saves/adopts them.

Feeding strategies to investigate **[open]** (all kept for now):

1. Import of public recipe datasets (check licences; often English-only).
2. Respectful crawler of recipe websites (schema.org Recipe). Legal/ethical review needed
   for an open-source project.
3. On-demand web search, importing results through the capture engine.

Out of scope: federation/sharing between instances.

### 4.4 Shopping list and recipe costs

- [Shopping and recipe costs](docs/features/shopping.md) aggregate selected recipes and extras by [ingredient](docs/features/ingredients.md) and store section. Planned meals can use the same calculation later.
- Converts units and rounds to **store package sizes**.
- Takes the pantry into account (what is already at home).

### 4.5 Meal planner (after v1)

- Meals covered: **lunch and dinner, configurable per day** and per user preference.
  Batch cooking is kept in mind but not targeted. **[decided]**
- Per-day context: headcount, "eating leftovers", "eating out", available time.
- Pulls from the personal library **and** the global catalog to keep variety.
- Optimization goals: seasonality, availability in Finnish stores, cost, **zero waste**,
  variety, preferences, time available.
- **Ingredient chaining**: instead of rejecting a recipe needing 300 g when the pack is
  600 g, plan another recipe later in the week that uses the remaining 300 g.
- **[open]** Let the user bring a reviewed fridge list into planning to use up leftovers
  in the first meals. Decide how to allocate quantities across meals.
- **[open]** calendar link (busy evenings → quick recipes).

### 4.6 Pantry (supports planner and shopping)

- **[open idea]** Camera barcode scanning belongs with a future smart fridge. The current store search accepts a typed product number.

- What is at home, opened packages, leftovers, expiry.
- **[open idea]** auto-fill from S-Group purchase history (S-Etukortti digital receipts /
  "ostotiedot") - to verify.

### 4.7 Store integration - S-market / S-kaupat (strong goal, pluggable)

- Strong wish **[decided]**: real prices, package sizes, and availability in Finland drive
  the planner (e.g. what meat is actually available and at what price).
- The S-kaupat adapter reads public prices and checks the requested branch and
  package. Shelf availability, account benefits and ordering remain open.
- Price choices are independent for each store. Manual prices work at other stores.
- **[open ideas]** Compare prices between stores and support a grocery budget.
  Store comparisons will need equivalent products, comparable package sizes and
  visible gaps for missing prices.

### 4.8 Cooking mode (later)

Keep instructions and ingredients together for each step. Support timers and
an awake screen. Explore hands-free navigation later.

## 5. Cross-cutting

- **Languages [decided]**: UI in French and English (i18n from the start, if it stays
  simple). Recipes are stored in their source language; ingredients map to a
  language-neutral canonical catalog (needed to match Finnish store products).
- **AI [decided]** is optional. Start with recipe models and speech recognition off.
  Each owner can select cloud providers or compatible endpoints. Leave API billing
  and quotas to those providers. Forkcast tracks food prices only.
- **Privacy** stays with each instance. Explain which inputs can leave the host when
  an owner enables services. Each device token is revocable.
- **Hosting [decided]** uses Docker Compose with PostgreSQL and a single runtime
  serving the web app, API and workers. A clean checkout must work without cloud keys.
  See [self-hosting](docs/self-hosting.md).
- **Technical direction [decided]**: monorepo. Backend in TypeScript with Fastify, following
  the author's private reference architecture. Client in Expo universal
  (see 4.1), sharing TypeScript contracts with the backend. Workers use the language best suited to each job. The project is meant to be developed
  efficiently with agents.

## 6. Roadmap (tentative)

| Phase     | Content                                                                                                                                                                                                         |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Step 0 ✅ | Share spikes (Shortcut, then native Expo). Decision: Expo universal client with native Share Extension                                                                                                          |
| v1        | Capture engine (text, prompt, voice, image, website, Instagram), editor, library, canonical ingredient catalog, catalog foundation, Expo app (iOS/Android/web), device pairing, IPA + AltStore/SideStore source |
| P0        | Ingredient identity, user-confirmed names, recipe and shopping costs, exact S-kaupat branch and product choices                                                                                                 |
| Next      | Investigate external recipe discovery with provenance, duplicate handling and adoption into the personal library                                                                                                |
| Then      | Shared taste signals and recommendations across discovery, the library, dinner suggestions and planning                                                                                                         |
| Planning  | Time, headcount, leftovers, seasonality, package costs and waste constraints                                                                                                                                    |
| Later     | Cooking mode redesign, calendar link, purchase-history pantry, desktop browser extension / email-in capture                                                                                                     |

The first discovery source should work for an empty library. Keep external
results distinct until the user saves one. A later preference engine can learn
from explicit feedback and cooking history. The same ranking can suggest dinner,
order results or supply candidates to the planner. The planner owns hard
constraints and package allocation. The choice of model remains open. Batch
cooking is parked.

## 7. Lessons from the first prototype

Keep async extraction, source provenance and review in the editor. Isolate
social video acquisition from the canonical recipe schema. Build the ingredient
and unit catalog early because shopping and planning both depend on it. Keep
self-hosting simple and support voice notes alongside written prompts.

## 8. Open questions

- Hosting target (VPS, home server, Raspberry Pi) - drives heavy jobs (transcription,
  video download, OCR).
- Untested share sources: Instagram carousel, TikTok, YouTube, several photos, video, Safari
  rendered DOM.
- Worker languages and job orchestration.
- Catalog feeding strategy and licences.
- Longer-term reliability of public S-kaupat price data and support for other retailers.
