import { parseJsonLdBlock } from "@forkcast/core/capture";
import { captureMetaSchema } from "@forkcast/core/contracts";
import { expect, it, vi } from "vitest";
import { createGuardedPageFetcher } from "../../../../infra/adapters/http/page-fetcher";
import { readSchemaRecipe } from "../domain/evidence";
import { prepareCaptureInput } from "../routes/put-capture/prepare-input";
import { captureFixture, row } from "../worker/test-support";
import type { UrlSource } from "./page";
import { sources } from "./registry";
import { matchSource } from "./source";

const cards: UrlSource = {
  id: "web.cards",
  rev: 1,
  match({ url }) {
    const target = URL.parse(url);
    return target?.hostname === "cards.example" && target.pathname.startsWith("/card/")
      ? 100
      : null;
  },
  async acquire({ snapshot, url, localeHint }, reader) {
    if (readSchemaRecipe(snapshot, url, localeHint)?.isComplete) return { kind: "acquired" };
    const result = await reader.fetchPage();
    if (result.kind === "needs_input" || !result.page?.mainText) return result;
    const { mainText, jsonLd } = result.page;
    if (parseJsonLdBlock(mainText) === null) return result;
    return {
      kind: "acquired",
      page: { ...result.page, mainText: null, jsonLd: [...jsonLd, mainText] },
    };
  },
};

const candidates = [...sources.url, cards];
const url = "https://cards.example/card/pilaf?utm_source=share";

it("specializes card URLs and leaves other pages to the built-in sources", () => {
  const match = (url: string) =>
    matchSource(candidates, { url, snapshot: [], localeHint: null }).id;
  expect(match(url)).toBe(cards.id);
  expect(match("https://cards.example/about")).toBe("web");
  expect(match("https://cards.example.invalid/card/pilaf")).toBe("web");
});

it("imports a card and reuses the structured evidence on retry without a model call", async () => {
  const meta = captureMetaSchema.parse({
    v: 1,
    inputKind: "url",
    url,
    note: "Keep one serving for tomorrow",
  });
  const input = prepareCaptureInput(meta);
  const fixture = captureFixture(input.evidence.map((draft) => row(draft.kind, draft)));
  const body = JSON.stringify({
    "@type": "Recipe",
    name: "Rice &amp; lemon",
    recipeIngredient: ["200 g rice", "1 lemon"],
    recipeInstructions: ["Boil the rice.", "Add lemon."],
  });
  const fetchImpl = vi.fn(
    async () => new Response(body, { headers: { "content-type": "text/plain" } }),
  );
  const reader = createGuardedPageFetcher({
    lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
    fetchImpl,
  });
  fixture.fetchPage.mockImplementation(reader.fetchPage);
  const run = () => fixture.run({ url, sources: candidates });
  await run();
  expect(fixture.evidence).toMatchObject([
    { kind: "user_text", textContent: meta.note },
    { kind: "jsonld", ordinal: 0, meta: { sourceId: cards.id, sourceRev: 1 } },
  ]);
  expect(fixture.state.saveDraft.mock.calls[0]?.[0]).toMatchObject({
    title: "Rice & lemon",
    source: { url, kind: "web" },
    groups: [{ lines: [{ rawText: "200 g rice" }, { rawText: "1 lemon" }] }],
    steps: [{ text: "Boil the rice." }, { text: "Add lemon." }],
  });

  await run();
  expect(fixture.state.saveDraft).toHaveBeenCalledTimes(2);
  expect(fixture.model).not.toHaveBeenCalled();
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  expect(fixture.writes).toHaveLength(1);
});
