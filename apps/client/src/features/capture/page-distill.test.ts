import { distillUrlOnDevice } from "./page-distill";
import {
  budgetCaptureMeta,
  decodeHtmlEntities,
  distillHtmlToPageMeta,
  hasRecipeJsonLd,
  isSafePublicHttpUrl,
  shouldDistillPageMeta,
} from "./page-distill-pure";

describe("page-distill", () => {
  it("decodes named, decimal, and hex HTML entities including French accents and emojis", () => {
    expect(
      decodeHtmlEntities("Poulet &amp; cr&#xe8;me fra&#238;che &#x1f357; &quot;maison&quot;"),
    ).toBe('Poulet & crème fraîche 🍗 "maison"');
  });

  it("extracts full Instagram Reel recipe caption from og:description without truncating at 2000 chars", () => {
    const longCaption = `12K likes, 45 comments - chef_test on Dec 20: 🍗 Poulet Gaston Gérard\nIngrédients:\n- 600 g de poulet\n- 200 ml de crème fraîche\n${"Étape détaillée de cuisson lente. ".repeat(75)}`;
    const html = `<!doctype html>
<html>
  <head>
    <meta property="og:title" content="Chef Test on Instagram: &quot;Poulet Gaston G&#xe9;rard&quot;" />
    <meta property="og:description" content="${longCaption.replaceAll('"', "&quot;")}" />
    <link rel="canonical" href="https://www.instagram.com/reel/ABC123/" />
  </head>
  <body></body>
</html>`;

    const meta = distillHtmlToPageMeta(html, "https://www.instagram.com/reel/ABC123/?igsh=xyz");
    expect(meta).not.toBeNull();
    expect(meta?.title).toBe('Chef Test on Instagram: "Poulet Gaston Gérard"');
    expect(meta?.canonicalUrl).toBe("https://www.instagram.com/reel/ABC123/");
    expect(meta?.description?.length).toBeGreaterThan(2200);
    expect(meta?.description).toContain("600 g de poulet");
  });

  it("extracts JSON-LD Recipe script blocks from recipe websites", () => {
    const html = `<html><head>
      <title>Cookies moelleux</title>
      <script type="application/ld+json">{"@type":"Recipe","name":"Cookies"}</script>
    </head><body></body></html>`;

    const meta = distillHtmlToPageMeta(html, "https://www.marmiton.org/recettes/cookies");
    expect(meta?.title).toBe("Cookies moelleux");
    expect(meta?.jsonLd).toEqual(['{"@type":"Recipe","name":"Cookies"}']);
  });

  it("fetches anonymously with credentials omit and degrades cleanly on network failure", async () => {
    let seenInit: RequestInit | undefined;
    const okFetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      seenInit = init;
      return new Response(
        '<html><head><meta property="og:description" content="200 g pâtes, 1 citron" /></head></html>',
        { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
      );
    }) as typeof fetch;

    const ok = await distillUrlOnDevice("https://www.instagram.com/reel/XYZ/", okFetch);
    expect(seenInit?.credentials).toBe("omit");
    expect(ok?.description).toBe("200 g pâtes, 1 citron");

    const offlineFetch = (async () => {
      throw new TypeError("Offline");
    }) as typeof fetch;
    const offline = await distillUrlOnDevice("https://www.instagram.com/reel/XYZ/", offlineFetch);
    expect(offline).toBeNull();
  });

  it("blocks local, loopback, RFC1918, link-local, IPv6 loopback, .local, and credentialed URLs before fetching (P0-10)", async () => {
    const blockedUrls = [
      "http://localhost:3000/secret",
      "http://sub.localhost/recipe",
      "http://127.0.0.1/admin",
      "http://10.0.0.1/nas",
      "http://172.16.5.4/internal",
      "http://192.168.1.20/router",
      "http://169.254.169.254/latest/meta-data/",
      "http://[::1]:8080/api",
      "http://[fe80::1]/",
      "http://[fd00::1]/",
      "http://[::ffff:127.0.0.1]/",
      "http://nas.local/recipes",
      "https://user:pass@example.com/private",
      "http://intranet/recipe",
    ];

    let fetchCalls = 0;
    const spyFetch = (async () => {
      fetchCalls += 1;
      return new Response("<html><title>Oops</title></html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      });
    }) as typeof fetch;

    for (const url of blockedUrls) {
      expect(isSafePublicHttpUrl(url)).toBe(false);
      expect(await distillUrlOnDevice(url, spyFetch)).toBeNull();
    }
    expect(fetchCalls).toBe(0);

    // Also reject redirects that land on a private/local destination.
    const redirectToLocalFetch = (async () => {
      const response = new Response("<html><title>Local</title></html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      });
      Object.defineProperty(response, "url", { value: "http://127.0.0.1/secret" });
      return response;
    }) as typeof fetch;
    expect(
      await distillUrlOnDevice("https://public.example.com/r", redirectToLocalFetch),
    ).toBeNull();
  });

  it("skips phone-side distillation only for real Recipe JSON-LD or >= 120 char description, never BreadcrumbList (P0-06)", () => {
    expect(shouldDistillPageMeta(undefined)).toBe(true);
    expect(
      shouldDistillPageMeta({
        title: "Blog",
        jsonLd: ['{"@context":"https://schema.org","@type":"BreadcrumbList"}'],
      }),
    ).toBe(true);
    expect(hasRecipeJsonLd(['{"@type":"BreadcrumbList"}'])).toBe(false);

    expect(
      shouldDistillPageMeta({
        description: "Court résumé",
      }),
    ).toBe(true);

    expect(
      shouldDistillPageMeta({
        jsonLd: [
          '{"@context":"https://schema.org","@graph":[{"@type":"WebSite"},{"@type":"Recipe","name":"Quiche"}]}',
        ],
      }),
    ).toBe(false);

    expect(
      shouldDistillPageMeta({
        description: "Ingrédients et étapes détaillées pour une quiche lorraine maison. ".repeat(3),
      }),
    ).toBe(false);
  });

  it("budgets serialized UTF-8 meta within 240 KiB without slicing mid-JSON and prioritizing user text & Recipe JSON-LD (P1-12)", () => {
    const recipeLd = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Recipe",
      name: "Tarte tatin",
      recipeIngredient: ["6 pommes", "150 g sucre"],
    });
    const hugeNonRecipeLd = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "WebPage",
      blob: "é".repeat(140_000),
    });

    const budgeted = budgetCaptureMeta(
      {
        v: 1,
        inputKind: "url",
        intent: "extract",
        url: "https://example.com/tarte",
        note: "Note utilisateur prioritaire",
        page: {
          title: "Tarte tatin",
          description: "Recette familiale de tarte tatin aux pommes caramélisées.",
          jsonLd: [hugeNonRecipeLd, recipeLd],
        },
      },
      10 * 1024,
    );

    const bytes = new TextEncoder().encode(JSON.stringify(budgeted)).length;
    expect(bytes).toBeLessThanOrEqual(10 * 1024);
    expect(budgeted.note).toBe("Note utilisateur prioritaire");
    expect(budgeted.page?.description).toContain("tarte tatin");
    expect(budgeted.page?.jsonLd).toEqual([recipeLd]);
    // Every remaining JSON-LD block must still parse as valid JSON (never sliced mid-object).
    for (const block of budgeted.page?.jsonLd ?? []) {
      expect(() => JSON.parse(block)).not.toThrow();
    }
  });
});
