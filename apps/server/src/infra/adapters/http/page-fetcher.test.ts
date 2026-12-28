import { describe, expect, it, vi } from "vitest";
import { createGuardedPageFetcher } from "./page-fetcher";

const address = "https://recipes.example.org/tarte";
const fetchPage = (body: string | Buffer, contentType = "text/html", status = 200) =>
  createGuardedPageFetcher({
    lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
    fetchImpl: async () =>
      new Response(typeof body === "string" ? body : Uint8Array.from(body), {
        status,
        headers: { "content-type": contentType },
      }),
  }).fetchPage(address);

describe("recipe page retrieval", () => {
  it("extracts HTML fragments without a body and handles empty pages", async () => {
    expect((await fetchPage("<p>2 eggs</p><p>Mix well.</p>")).mainText).toBe("2 eggs\nMix well.");
    expect((await fetchPage("")).mainText).toBeNull();
  });

  it("does not follow a short link to Instagram", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () =>
        new Response(null, {
          status: 302,
          headers: { location: "https://www.instagram.com./reel/demo/" },
        }),
    );
    const fetcher = createGuardedPageFetcher({
      lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
      fetchImpl,
    });
    await expect(fetcher.fetchPage(address)).rejects.toThrow("Instagram pages");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("preserves list items in recipe text when structured parsing is unavailable", async () => {
    const page =
      await fetchPage(`<html><head><title>Cake</title><script type="APPLICATION/LD+JSON">{"@type":"WebPage"}</script></head><body>
      <nav>Log in to continue</nav><article><h2>Ingrédients</h2><ul><li>100 g farine</li><li>2 œufs</li><li>20 g beurre</li></ul>
      <p>Mélanger.<br>Enfourner.</p></article></body></html>`);
    expect(page.jsonLd).toEqual(['{"@type":"WebPage"}']);
    expect(page.mainText).toMatch(/100 g farine\n+2 œufs\n+20 g beurre/);
    expect(page.mainText).toMatch(/Mélanger\.\n+Enfourner\./);
    expect(page.mainText).not.toContain("Log in");
  });

  it("supports plain text, non-UTF8 French responses and standalone JSON-LD", async () => {
    const page = await fetchPage(
      Buffer.from("Pâte à crêpes\n2 oeufs", "latin1"),
      'text/plain; charset="ISO-8859-1"',
    );
    expect(page.mainText).toBe("Pâte à crêpes\n2 oeufs");
    const block = '{"@type":"Recipe","name":"Soupe"}';
    expect(await fetchPage(block, "application/ld+json")).toMatchObject({
      jsonLd: [block],
      mainText: null,
    });
  });

  it.each([401, 404, 408, 429, 503])("classifies status %i for retry policy", async (status) => {
    await expect(fetchPage("Unavailable", "text/plain", status)).rejects.toMatchObject({
      details: { retryable: [408, 429, 503].includes(status) },
    });
  });

  it.each([
    ["EAI_AGAIN", true],
    ["ENOTFOUND", false],
  ] as const)("classifies DNS %s without sending HTTP", async (code, retryable) => {
    const fetchImpl = vi.fn<typeof fetch>();
    const fetcher = createGuardedPageFetcher({
      lookupFn: async () => {
        throw Object.assign(new Error("DNS lookup failed"), { code });
      },
      fetchImpl,
    });
    await expect(fetcher.fetchPage(address)).rejects.toMatchObject({ details: { retryable } });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("enforces the request deadline while waiting on DNS", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const fetcher = createGuardedPageFetcher({
      lookupFn: () => new Promise(() => {}),
      fetchImpl,
      timeoutMs: 20,
    });
    await expect(fetcher.fetchPage(address)).rejects.toMatchObject({ name: "TimeoutError" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
