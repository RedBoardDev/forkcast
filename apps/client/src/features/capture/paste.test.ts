import { createApiClient } from "../../lib/api/client";
import { clearPaste, linkFields, pastedRecipe, pendingPaste, preparePaste } from "./paste";

it("keeps a Reel caption and a separate note when pasting into the URL field", () => {
  const link = "https://instagram.com/reel/Cake123/";
  const caption = `200 g de farine\n2 citrons\n${link}`;
  expect(linkFields(caption, "Pour samedi")).toEqual({
    url: link,
    note: `Pour samedi\n\n${caption}`,
  });
  expect(linkFields(link, "Pour samedi")).toEqual({ url: link, note: "Pour samedi" });
  expect(linkFields(caption, caption)?.note).toBe(caption);
});

it("retains the source of long text and refuses to clip an overflowing caption", () => {
  const url = "https://example.com/recipe";
  const text = `${"A".repeat(10_000)}\n${url}`;
  expect(linkFields(text, "")).toBeNull();
  expect(pastedRecipe(text)).toMatchObject({ kind: "text", text, url });
});

it("opens a link without duplicating it in the note and keeps the caption with a shared link", () => {
  expect(pastedRecipe(" https://example.com/cake\n")).toMatchObject({
    kind: "url",
    url: "https://example.com/cake",
    note: "",
  });
  const caption = "Tarte aux pommes\nhttps://example.com/tarte.";
  expect(pastedRecipe(caption)).toMatchObject({
    kind: "url",
    url: "https://example.com/tarte",
    note: caption,
  });
});

it("preserves multiline text and long captions without clipping them to the note limit", () => {
  const recipe = "200 g de farine\n2 citrons";
  expect(pastedRecipe(recipe)).toMatchObject({ kind: "text", text: recipe });
  const long = `${recipe.repeat(500)} https://example.com`;
  expect(pastedRecipe(long)).toMatchObject({ kind: "text", text: long });
});

it("leaves invalid links in the URL validator and rejects unsupported clipboard contents", () => {
  expect(pastedRecipe("https:example.com")).toMatchObject({ kind: "url" });
  expect(pastedRecipe("  ")).toEqual({ error: "empty" });
  expect(pastedRecipe("forkcast://pair")).toEqual({ error: "empty" });
  expect(pastedRecipe("a".repeat(100_001))).toEqual({ error: "tooLarge" });
});

it("isolates pending text by session and clears only the consumed paste", () => {
  const api = createApiClient({ baseUrl: "https://example.com" });
  const paste = pastedRecipe("Une tarte");
  if ("error" in paste) throw new Error("Expected a text paste");
  const first = preparePaste(api, paste);
  const second = preparePaste(api, paste);
  clearPaste(api, first);
  expect(pendingPaste(api, first)).toBeUndefined();
  expect(pendingPaste(createApiClient({ baseUrl: api.baseUrl }), second)).toBeUndefined();
  expect(pendingPaste(api, second)).toEqual(paste);
  clearPaste(api, second);
  expect(pendingPaste(api, second)).toBeUndefined();
});
