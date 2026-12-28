import { describe, expect, it } from "vitest";
import { createSKaupat } from "./s-kaupat";
import { createProductIndex, productEntries, productNumber } from "./s-kaupat-index";
import { parseSKaupatProduct } from "./s-kaupat-product";

const ean = "6414891801020";
const observed = "2026-12-27T12:00:00.000Z";
const page = (
  name: string,
  price: number,
  comparisonPrice: number,
  comparisonUnit = "KG",
  depositPrice = 0,
  weight: number | null = null,
) => {
  const storeId = "513971200";
  const apolloState = {
    ROOT_QUERY: { currentStoreId: storeId },
    [`Store:${JSON.stringify({ id: storeId })}`]: { name: "Prisma Test" },
    [`Product:${JSON.stringify({ id: ean, storeId })}`]: {
      id: ean,
      ean,
      storeId,
      name,
      depositPrice,
      measurement: { pceApproxWeight: weight },
      pricing: {
        quantityMultiplier: 1,
        salesUnit: "PCE",
        isApproximatePrice: weight !== null,
        currentPrice: price,
        comparisonUnit,
        comparisonPrice,
      },
    },
  };
  return (
    '<script type="application/json" id="__NEXT_DATA__">' +
    JSON.stringify({ props: { pageProps: { apolloState } } }) +
    "</script>"
  );
};
const chicken = page("Kanan fileesuikale 300g", 2.99, 9.97);
const origin = "https://www.s-kaupat.fi";
const url = `${origin}/tuote/kanan-fileesuikale-300g/${ean}`;

describe("S-kaupat product offers", () => {
  it("binds price and store to the requested product", () => {
    expect(parseSKaupatProduct(chicken, ean, observed)).toMatchObject({
      storeName: "Prisma Test",
      size: 300,
      unit: "g",
      priceCents: 299,
      loose: false,
      observedAt: observed,
    });
    expect(parseSKaupatProduct(chicken, "2005023400002", observed)).toBeNull();
  });
  it("keeps bottle deposits separate and uses the multipack size", () => {
    expect(
      parseSKaupatProduct(page("Juoma 2 x 0,25 l", 2.78, 4.96, "LTR", 0.3), ean, observed),
    ).toMatchObject({ size: 500, unit: "ml", priceCents: 248, depositCents: 30 });
  });
  it("recognizes eggs and loose produce", () => {
    expect(
      parseSKaupatProduct(page("Kanan munat M10 580g", 2.45, 4.22), ean, observed),
    ).toMatchObject({ unit: "piece", size: 10 });
    expect(
      parseSKaupatProduct(page("Sitruuna", 0.62, 2.89, "KG", 0, 0.215), ean, observed),
    ).toMatchObject({ priceCents: 289, unit: "g", size: 1000, gramsPerPiece: 215, loose: true });
  });
  it.each([
    "",
    "<script id='__NEXT_DATA__'>{</script>",
    page("Tomaatit 400g 220g", 4, 10),
    page("Maito 1l", 0.85, 12, "LTR"),
    page("Maito", 2, 2, "LTR"),
  ])("declines unverifiable packs (%#)", (html) => {
    expect(parseSKaupatProduct(html, ean, observed)).toBeNull();
  });
});
describe("public product search", () => {
  it("accepts only direct product identifiers and public links", () => {
    expect(productNumber(`${url}?a=b`)).toBe(ean);
    expect(productNumber(`https://example.org/tuote/${ean}`)).toBeNull();
    expect(productNumber(`https://www.s-kaupat.fi.example.org/tuote/${ean}`)).toBeNull();
  });
  it("folds Finnish diacritics, requires every token and deduplicates entries", () => {
    const loc = `<loc>${origin}/tuote/coop-oliivioljy-500ml/${ean}</loc>`;
    const entries = productEntries(`${loc + loc}<loc>https://example.org/tuote/oil/11111111</loc>`);
    const search = createProductIndex(entries);
    expect(search("oliiviöljy")).toEqual([ean]);
    expect(search("oliiviöljy luomu")).toEqual([]);
  });
  it("coalesces requests and never forwards the search string", async () => {
    const calls: string[] = [];
    const store = createSKaupat(async (path) => {
      calls.push(path);
      if (path.endsWith("index.xml"))
        return new Response(`<loc>${origin}/sitemap_products_0.xml</loc>`);
      if (path.endsWith("0.xml")) return new Response(`<loc>${url}</loc>`);
      if (path === url) return new Response(chicken);
      return new Response(null, { status: 308, headers: { location: url } });
    });
    const [a, b] = await Promise.all([store.search("fileesuikale"), store.search("fileesuikale")]);
    expect(a.items).toHaveLength(1);
    expect(b).toEqual(a);
    expect(await store.search(ean)).toEqual(a);
    expect(calls).toEqual([
      `${origin}/sitemap_index.xml`,
      `${origin}/sitemap_products_0.xml`,
      `${origin}/tuote/${ean}`,
      url,
    ]);
  });
  it("refuses external redirects and retries failed requests", async () => {
    let calls = 0;
    const store = createSKaupat(async () =>
      ++calls === 1
        ? new Response(null, {
            status: 301,
            headers: { location: `https://example.org/tuote/fake/${ean}` },
          })
        : new Response(chicken),
    );
    await expect(store.search(ean)).rejects.toThrow("unavailable");
    expect((await store.search(url)).items).toHaveLength(1);
    expect(calls).toBe(2);
  });
});
describe("store-scoped offers", () => {
  it("isolates quotes by branch and preserves the requested branch through a product redirect", async () => {
    const seen: string[] = [];
    const store = createSKaupat(async (path) => {
      seen.push(path);
      if (path.includes(`/tuote/${ean}`))
        return new Response(null, {
          status: 308,
          headers: { location: `${url}?storeId=513971200` },
        });
      const branch = new URL(path).searchParams.get("storeId");
      if (branch === "552105918")
        return new Response(
          chicken.replaceAll("513971200", "552105918").replace("Prisma Test", "Alepa Test"),
        );
      return new Response(chicken);
    });
    const [a, b] = await Promise.all([
      store.lookup(ean, "513971200"),
      store.search(ean, "552105918"),
    ]);
    expect(a?.storeId).toBe("513971200");
    expect(b.items[0]?.storeName).toBe("Alepa Test");
    expect(await store.lookup(ean, "552105918")).toEqual(b.items[0]);
    expect(seen).toHaveLength(4);
    expect(await store.search(ean, "626131668")).toEqual({ items: [], partial: true });
    expect(await store.lookup(ean, "626131668")).toBeNull();
  });
});

it("verifies reverse multipacks, piece counts and labelled weights against the comparison price", () => {
  expect(parseSKaupatProduct(page("Juoma 250 ml × 4", 4, 4, "LTR"), ean, observed)).toMatchObject({
    size: 1000,
    unit: "ml",
  });
  expect(parseSKaupatProduct(page("Paprika 3 kpl 450 g", 2.7, 6), ean, observed)).toMatchObject({
    size: 450,
    gramsPerPiece: 150,
    unit: "g",
  });
  expect(parseSKaupatProduct(page("Munat M10 580 g", 2.45, 8), ean, observed)).toBeNull();
  expect(parseSKaupatProduct(page("Pussi 4kpl", 3, 1, "PCE"), ean, observed)).toBeNull();
});
it("refreshes the selected SKU and updates its cache without changing another branch", async () => {
  let calls = 0;
  const store = createSKaupat(
    async () => new Response(++calls === 1 ? chicken : page("Fileesuikale 300g", 3, 10)),
  );
  expect((await store.lookup(ean))?.priceCents).toBe(299);
  expect((await store.search(ean, undefined, { refresh: true })).items[0]?.priceCents).toBe(300);
  expect((await store.lookup(ean))?.priceCents).toBe(300);
  expect(calls).toBe(2);
});
