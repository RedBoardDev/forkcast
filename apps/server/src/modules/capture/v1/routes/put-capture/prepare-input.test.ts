import { captureMetaSchema } from "@forkcast/core/contracts";
import { describe, expect, it } from "vitest";
import { prepareCaptureInput } from "./prepare-input";

describe("capture upload evidence", () => {
  it("keeps a long text hint valid when an emoji crosses the title boundary", () => {
    const prefix = "A".repeat(119);
    const text = `${prefix}🍋\nMix and stir`;
    const input = prepareCaptureInput({ v: 1, inputKind: "text", intent: "extract", text });
    expect(input.titleHint).toBe(prefix);
    expect(input.evidence[0]?.textContent).toBe(text);
  });

  it("preserves roles and positions in a mixed share and keeps URL identity separate", () => {
    const url = "https://www.instagram.com/reel/Cake12345/?utm_source=share";
    const prepared = prepareCaptureInput(
      captureMetaSchema.parse({
        v: 1,
        inputKind: "image",
        url,
        text: "<p>Use 150 g flour</p>",
        note: "Double the portions",
        page: {
          title: "Lemon &amp; ginger",
          description: "By <b>Chef</b>",
          author: "Chef",
          canonicalUrl: "https://recipes.test/lemon?from=feed#comments",
          jsonLd: ["bad json", JSON.stringify({ name: "Lemon &amp; ginger" })],
          mainText: "<p>Stir.</p><p>Bake.</p>",
        },
      }),
    );
    expect(prepared).toMatchObject({
      sourceUrl: url,
      sourceKind: "social",
      sourceUrlNorm: "https://instagram.com/p/Cake12345",
      titleHint: "Lemon & ginger",
    });
    expect(prepared.evidence).toEqual([
      {
        partKey: "input",
        ordinal: 0,
        kind: "user_text",
        role: "primary_text",
        textContent: "Use 150 g flour",
      },
      {
        partKey: "note",
        ordinal: 1,
        kind: "user_text",
        role: "user_note",
        textContent: "Double the portions",
      },
      {
        partKey: "client_page",
        ordinal: 0,
        kind: "page_meta",
        role: "client_page_meta",
        textContent: "Lemon & ginger\nBy Chef",
        meta: {
          title: "Lemon & ginger",
          description: "By Chef",
          author: "Chef",
          canonicalUrl: "https://recipes.test/lemon",
        },
      },
      {
        partKey: "client_page",
        ordinal: 1,
        kind: "jsonld",
        role: "client_jsonld",
        textContent: JSON.stringify({ name: "Lemon & ginger" }),
      },
      {
        partKey: "client_page",
        ordinal: 0,
        kind: "page_text",
        role: "client_page_text",
        textContent: "Stir.\nBake.",
      },
    ]);
  });

  it("drops empty parts and keeps a URL-only upload available for acquisition", () => {
    const prepared = prepareCaptureInput({
      v: 1,
      inputKind: "url",
      intent: "extract",
      url: "https://recipes.test/lemon",
      note: " ",
      text: "<script>unused</script>",
      page: { mainText: "<!--empty-->", jsonLd: ["null"] },
    });
    expect(prepared.titleHint).toBe("recipes.test");
    expect(prepared.evidence).toEqual([]);
  });

  it("keeps a metadata-only snapshot and a text title hint for supersession", () => {
    const prepared = prepareCaptureInput({
      v: 1,
      inputKind: "text",
      intent: "extract",
      text: "Cake\n150 g flour",
      page: { author: "Chef" },
    });
    expect(prepared).toMatchObject({
      titleHint: "Cake",
      sourceUrl: null,
      sourceKind: null,
      sourceUrlNorm: null,
    });
    expect(prepared.evidence[1]).toMatchObject({
      kind: "page_meta",
      textContent: null,
      meta: { author: "Chef" },
    });
  });
});
