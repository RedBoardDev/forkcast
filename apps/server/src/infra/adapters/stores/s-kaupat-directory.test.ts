import {
  findStores,
  locateStore,
  searchStoreProducts,
  suggestStoreProducts,
} from "@forkcast/core/contracts";
import { describe, expect, it } from "vitest";
import { createSKaupat } from "./s-kaupat";

const id = "626131668";
const slug = "s-market-kaleva";
const row = {
  id,
  name: "S-market Kaleva",
  slug,
  brand: "s-market",
  location: {
    address: {
      street: { default: "Sammonkatu 60" },
      postcode: "33540",
      postcodeName: { default: "Tampere" },
    },
    coordinates: { lat: "61.49427", lon: "23.812955" },
  },
};
const page = (apolloState: object) =>
  '<script id="__NEXT_DATA__">' +
  JSON.stringify({ props: { pageProps: { apolloState } } }) +
  "</script>";
const root = "https://www.s-kaupat.fi";
describe("S-kaupat directory", () => {
  it("selects only referenced stores, preserves the result count and bounds query parameters", async () => {
    const paths: string[] = [];
    const key = `StoreInfo:${id}`;
    const html = page({
      ROOT_QUERY: {
        "searchStores:{}": {
          totalCount: 35,
          stores: [{ __ref: key }, { __ref: key }, { __ref: "StoreInfo:123456780" }],
        },
      },
      [key]: row,
      "StoreInfo:123456780": row,
      "StoreInfo:777777777": { ...row, id: "777777777" },
    });
    const grocer = createSKaupat(async (path) => {
      paths.push(path);
      return new Response(html);
    });
    const found = await grocer.find("Töölö & A", "s-market");
    expect(found.items).toHaveLength(1);
    expect(found.items[0]).toMatchObject({
      name: row.name,
      provider: "s-kaupat",
      id,
      chain: "s-market",
      address: "Sammonkatu 60, 33540 Tampere",
    });
    expect(found.total).toBe(35);
    expect(await grocer.find("Töölö & A", "s-market")).toEqual(found);
    expect(paths).toEqual([`${root}/myymalat/s-market?query=T%C3%B6%C3%B6l%C3%B6%20%26%20A`]);
  });
  it("distinguishes no matches from structural changes upstream", async () => {
    const grocer = createSKaupat(
      async (path) =>
        new Response(
          path.includes("none")
            ? page({ ROOT_QUERY: { "searchStores:{}": { stores: [], totalCount: 0 } } })
            : "<html/>",
        ),
    );
    expect(await grocer.find("none")).toEqual({ items: [], total: 0 });
    await expect(grocer.find("Helsinki")).rejects.toThrow();
  });
  it("follows a canonical store slug only for the same branch", async () => {
    const key = `Store:${JSON.stringify({ id })}`;
    const grocer = createSKaupat(async (path) =>
      path.endsWith(`${slug}/${id}`)
        ? new Response(page({ [key]: row }))
        : new Response(null, { status: 308, headers: { location: `/myymala/${slug}/${id}` } }),
    );
    const result = await grocer.locate(id, `${slug}-tampere`);
    expect(result.coordinates).toEqual({ latitude: 61.49427, longitude: 23.812955 });
    await expect(grocer.locate("552105918", "alepa-test")).rejects.toThrow("redirect");
    await expect(
      createSKaupat(async () => new Response(page({ [key]: { ...row, id: "552105918" } }))).locate(
        id,
        slug,
      ),
    ).rejects.toThrow("Unverified");
  });
  it("rejects malformed ids, slugs and filters before making a request", () => {
    expect(findStores.body.safeParse({ query: "", chain: "alepa" }).success).toBe(true);
    expect(findStores.body.safeParse({ query: "", chain: "../store" }).success).toBe(false);
    expect(findStores.body.safeParse({ query: " " }).success).toBe(false);
    expect(locateStore.body.safeParse({ storeId: id, slug: "../evil" }).success).toBe(false);
    const storeId = `${id}&storeId=1`;
    expect(searchStoreProducts.body.safeParse({ storeId, query: "maito" }).success).toBe(false);
    expect(
      suggestStoreProducts.body.safeParse({
        storeId,
        ingredientIds: ["8b189e1c-9093-41dc-8ba3-c56e45fc8a87"],
      }).success,
    ).toBe(false);
  });
});
