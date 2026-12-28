import { describe, expect, it } from "vitest";
import { scrubCaptureText, scrubJsonLdBlock } from "./scrubber";

describe("scrubCaptureText", () => {
  it("strips scripts, styles, comments, and HTML tags while keeping line breaks", () => {
    const html = `
      <style>.x { color: red; }</style>
      <script>alert("xss")</script>
      <!-- secret comment -->
      <h1>Tarte &amp; Cr&egrave;me</h1>
      <p>200 g farine<br/>3 &oelig;ufs</p>
      <p>Cuire &#189; heure</p>
    `;
    const result = scrubCaptureText(html);
    expect(result).not.toContain("alert");
    expect(result).not.toContain("color: red");
    expect(result).not.toContain("secret comment");
    expect(result).toContain("Tarte &");
    expect(result).toContain("200 g farine");
    expect(result).toContain("Cuire ½ heure");
  });

  it("redacts emails, query tokens, and bearer secrets", () => {
    const dirty =
      "Contact chef@example.com or open https://site.test/r?token=supersecret123&id=42 with Bearer eyJhbGciOiJIUzI1NiJ9.payload";
    const cleaned = scrubCaptureText(dirty);
    expect(cleaned).toContain("[redacted-email]");
    expect(cleaned).not.toContain("chef@example.com");
    expect(cleaned).toContain("token=[redacted]&id=42");
    expect(cleaned).not.toContain("supersecret123");
    expect(cleaned).toContain("Bearer [redacted]");
    expect(cleaned).not.toContain("eyJhbGciOiJIUzI1NiJ9");
  });

  it("enforces maxChars cap", () => {
    const longText = "a".repeat(200);
    expect(scrubCaptureText(longText, 50)).toHaveLength(50);
  });
});

describe("page-derived evidence", () => {
  it("decodes French typography without losing inequalities or splitting emoji", () => {
    expect(
      scrubCaptureText(
        "&Eacute;taler &frac13; de la cr&egrave;me d'&oelig;uf &lt; 5 mm &gt; 2 mm.",
      ),
    ).toBe("Étaler ⅓ de la crème d'œuf < 5 mm > 2 mm.");
    expect(scrubCaptureText("🍋🍋", 3)).toBe("🍋");
    expect(scrubCaptureText("&constructor; &#xD800;")).toBe("&constructor; �");
  });

  it("sanitizes decoded JSON-LD without breaking escaped strings or graph references", () => {
    const graph = JSON.stringify({
      "@graph": [
        {
          "@id": "#recipe",
          name: "Les &quot;croissants&quot;",
          text: "chef@example.org<br>Cuire 10 min",
        },
        { author: "chef@example.org", url: "https://example.org/?token=demo&amp;id=2" },
      ],
    });
    const clean = scrubJsonLdBlock(`<![CDATA[${graph}]]>`);
    expect(JSON.parse(clean ?? "")).toEqual({
      "@graph": [
        { "@id": "#recipe", name: 'Les "croissants"', text: "[redacted-email]\nCuire 10 min" },
        { author: "[redacted-email]", url: "https://example.org/?token=[redacted]&id=2" },
      ],
    });
    expect(scrubJsonLdBlock("{broken")).toBeNull();
    expect(scrubJsonLdBlock("[".repeat(5000) + "]".repeat(5000))?.length).toBeLessThan(80);
  });
});
