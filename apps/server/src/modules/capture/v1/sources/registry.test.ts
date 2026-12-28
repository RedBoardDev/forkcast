import { describe, expect, it } from "vitest";
import { captureFixture, complete, page, row } from "../worker/test-support";
import type { UrlSource } from "./page";
import { sources } from "./registry";
import { matchSource } from "./source";

// Test-only connector for a cooking channel whose recipe follows a chapter marker.
const channel: UrlSource = {
  id: "social.test-channel",
  rev: 2,
  match: ({ url }) => (new URL(url).hostname === "cooking.youtube.com" ? 30 : null),
  async acquire({ snapshot }, reader) {
    if (snapshot.some((row) => row.kind === "caption")) return { kind: "acquired" };
    const fetched = await reader.fetchPage();
    if (fetched.kind === "needs_input") return fetched;
    const caption = fetched.page?.mainText?.split("Recipe starts here")[1];
    return caption ? { kind: "acquired", page: { caption } } : fetched;
  },
};

const channelUrl = "https://cooking.youtube.com/watch?v=example";
const registered = [...sources.url, channel];

describe("capture source registration", () => {
  it("uses unambiguous source identifiers and positive integer revisions for provenance", () => {
    const registered = [...sources.url, sources.text, sources.image, sources.audio, sources.video];
    expect(new Set(registered.map((source) => source.id)).size).toBe(registered.length);
    for (const source of registered) {
      expect(source.id.trim()).not.toBe("");
      expect(Number.isInteger(source.rev) && source.rev > 0).toBe(true);
    }
  });

  it("names the conflicting sources and refuses invalid scores", () => {
    const input = { url: channelUrl, localeHint: null, snapshot: [] };
    const other = { ...channel, id: "another.channel" };
    expect(() => matchSource([channel, other], input)).toThrow(
      "social.test-channel and another.channel",
    );
    const invalid = { ...channel, match: () => Number.NaN };
    expect(() => matchSource([invalid], input)).toThrow(
      "Invalid match score for social.test-channel",
    );
  });

  it("adds a higher-scoring site by registration alone, persists its scrubbed evidence and resumes it", async () => {
    const fixture = captureFixture();
    fixture.fetchPage.mockResolvedValue({
      ...page,
      mainText:
        "Unrelated preamble. Recipe starts here\n200 g flour\n2 eggs\n300 ml milk\nMix and fry. chef@example.test",
    });
    await fixture.run({ url: channelUrl, sources: registered });
    expect(fixture.writes).toEqual([
      expect.objectContaining({
        kind: "caption",
        partKey: "url",
        ordinal: 0,
        textContent: "200 g flour\n2 eggs\n300 ml milk\nMix and fry. [redacted-email]",
        meta: { sourceId: "social.test-channel", sourceRev: 2 },
      }),
    ]);
    expect(fixture.model.mock.calls[0]?.[0]).toMatchObject({
      evidenceText: fixture.writes[0]?.textContent,
      sourceUrl: "https://cooking.youtube.com/watch",
    });
    expect(fixture.state.saveDraft.mock.calls[0]?.[0].source.url).toBe(channelUrl);
    await fixture.run({ url: channelUrl, sources: registered });
    expect(fixture.fetchPage).toHaveBeenCalledOnce();
    expect(fixture.writes).toHaveLength(1);
  });

  it("rejects ties at the best score before acquisition, independent of registration order", () => {
    const input = { url: channelUrl, localeHint: null, snapshot: [] };
    const collision = { ...channel, id: "second" };
    expect(() => matchSource([...registered, collision], input)).toThrow(
      "Ambiguous capture source",
    );
    const specific = { ...channel, id: "more-specific", match: () => 40 };
    expect(matchSource([channel, collision, specific], input)).toBe(specific);
    expect(matchSource([specific, collision, channel], input)).toBe(specific);
    expect(() => matchSource([channel], { ...input, url: page.finalUrl })).toThrow(
      "Missing capture source",
    );
  });

  it("falls back to web for unrelated hosts and completes a title-only snapshot with scrubbed JSON-LD", async () => {
    const fixture = captureFixture([row("page_meta", { textContent: "Menu" })]);
    fixture.fetchPage.mockResolvedValue({
      ...page,
      title: "Rice",
      author: "chef@example.test",
      finalUrl: "https://example.test/recipe?visitor=abc",
      canonicalUrl: "https://example.test/rice#info",
      jsonLd: ["bad", complete],
      mainText: "<script>tracking</script>Boil rice",
    });
    await fixture.run({ url: page.finalUrl, sources: registered });
    expect(fixture.writes).toMatchObject([
      {
        kind: "page_meta",
        meta: {
          finalUrl: page.finalUrl,
          canonicalUrl: "https://example.test/rice",
          sourceId: "web",
          author: "[redacted-email]",
        },
      },
      { kind: "jsonld", ordinal: 1 },
      { kind: "page_text", textContent: "Boil rice" },
    ]);
    expect(fixture.state.saveDraft.mock.calls[0]?.[0].title).toBe("Rice");
    expect(fixture.model).not.toHaveBeenCalled();
    await fixture.run({ url: page.finalUrl, sources: registered });
    expect(fixture.fetchPage).toHaveBeenCalledOnce();
  });

  it("keeps a generic social snapshot even when thin, fetching only when absent", async () => {
    const url = "https://www.youtube.com/watch?v=abcdef";
    const thin = captureFixture([row("page_meta", { textContent: "Menu" })]);
    await thin.run({ url, sources: registered });
    expect(thin.fetchPage).not.toHaveBeenCalled();
    expect(thin.state.needsInput).toHaveBeenCalledWith(
      expect.objectContaining({ reasonCode: "INSUFFICIENT_CONTENT" }),
    );
    const missing = captureFixture();
    missing.fetchPage.mockResolvedValue({ ...page, jsonLd: [complete] });
    await missing.run({ url, sources: registered });
    expect(missing.writes[0]?.meta?.sourceId).toBe("social");
    expect(missing.state.saveDraft).toHaveBeenCalledOnce();
  });

  it.each([
    ["https://www.instagram.com/reel/ABC123/", null, "LOGIN_WALL"],
    ["https://instagr.am/p/ABC123/", "Link in bio", "INSUFFICIENT_CONTENT"],
    ["https://m.instagram.com/reel/ABC123/", "Log in to Instagram", "LOGIN_WALL"],
  ])("never fetches %s or spends on missing or weak captions", async (url, caption, reasonCode) => {
    const fixture = captureFixture(caption ? [row("page_meta", { textContent: caption })] : []);
    await fixture.run({ url });
    expect(fixture.state.needsInput).toHaveBeenCalledWith(expect.objectContaining({ reasonCode }));
    expect(fixture.fetchPage).not.toHaveBeenCalled();
    expect(fixture.model).not.toHaveBeenCalled();
  });

  it("does not mistake weak user text for a login wall", async () => {
    const fixture = captureFixture([row("user_text", { textContent: "Dinner" })]);
    await fixture.run({ url: "https://instagram.com/reel/ABC123/" });
    expect(fixture.state.needsInput).toHaveBeenCalledWith(
      expect.objectContaining({ reasonCode: "INSUFFICIENT_CONTENT" }),
    );
  });

  it("uses a companion transcript when the page itself is missing", async () => {
    const fixture = captureFixture([
      row("transcript", { textContent: "Mix 200 g flour with 2 eggs and fry." }),
    ]);
    await fixture.run({ url: "https://instagram.com/reel/ABC123/" });
    expect(fixture.fetchPage).not.toHaveBeenCalled();
    expect(fixture.state.saveDraft).toHaveBeenCalledOnce();
    expect(fixture.state.needsInput).not.toHaveBeenCalled();
  });

  it("keeps a complete client caption and author through conversion without fetching", async () => {
    const fixture = captureFixture([
      row("page_meta", {
        textContent: "200 g flour\n2 eggs\n300 ml milk\nMix and fry. #food",
        meta: { author: "@cook" },
      }),
    ]);
    await fixture.run({ url: "https://instagram.com/reel/ABC123/" });
    expect(fixture.fetchPage).not.toHaveBeenCalled();
    expect(fixture.model.mock.calls[0]?.[0].evidenceText).toBe(
      "200 g flour\n2 eggs\n300 ml milk\nMix and fry.",
    );
    expect(fixture.state.saveDraft.mock.calls[0]?.[0].source.author).toBe("@cook");
  });
});
