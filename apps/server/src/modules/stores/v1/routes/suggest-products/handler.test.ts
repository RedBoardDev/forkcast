import { type StorePrice, suggestStoreProducts } from "@forkcast/core/contracts";
import { describe, expect, it } from "vitest";
import { buildApp } from "../../../../../app/build-app";
import { createNoopCaptureQueue, fakeDb, testConfig } from "../../../../../app/test-support";
import type { StorePort } from "../../../../../infra/adapters/stores/port";
import { catalogId, readCatalogSeed } from "../../../../catalog/exposed";
import { suggestedProducts } from "../../s-kaupat-products";
import { suggestProductsHandler } from "./handler";

const ingredient = (key: string) => catalogId("ingredient", key);
const price = (productId: string): StorePrice => ({
  source: "s-kaupat",
  productId,
  priceCents: 135,
  currency: "EUR",
  depositCents: 0,
  unit: "g",
  loose: false,
  size: 500,
  approximate: false,
  gramsPerPiece: null,
  observedAt: "2026-12-27T00:00:00.000Z",
  name: "Test product",
  storeId: "1234",
  storeName: "Prisma Test",
});

const exercise = async (ids: string[], lookup: StorePort["lookup"]) => {
  const handler = suggestProductsHandler({
    lookup,
    search: async () => ({ items: [], partial: false }),
  });
  const request = { body: suggestStoreProducts.body.parse({ ingredientIds: ids }) };
  return handler(request as Parameters<typeof handler>[0]);
};

describe("suggestions for known ingredients", () => {
  it("binds each recommendation to a unique real catalog key", () => {
    const ids = new Set(readCatalogSeed().ingredients.map((i) => ingredient(i.key)));
    for (const [id, value] of suggestedProducts) {
      expect(ids.has(id)).toBe(true);
      expect(value).toMatch(/^\d{13}$/);
    }
    expect(new Set(suggestedProducts.values()).size).toBe(suggestedProducts.size);
  });
  it("only requests distinct, curated products and preserves partial results", async () => {
    const calls: string[] = [];
    const result = await exercise(["milk", "egg", "egg", "water"].map(ingredient), async (id) => {
      calls.push(id);
      if (id === "6414893096523") throw new Error("unavailable");
      return price(id);
    });
    expect(calls).toEqual(["6415712506032", "6414893096523"]);
    expect(result).toMatchObject({
      partial: true,
      items: [{ ingredientId: ingredient("milk"), price: { productId: "6415712506032" } }],
    });
  });
  it("drops responses with a different product identifier", async () => {
    expect(await exercise([ingredient("milk")], async () => price("1111111111111"))).toEqual({
      items: [],
      partial: true,
    });
  });
  it("passes the exact branch through and drops prices from another store", async () => {
    const handler = suggestProductsHandler({
      async lookup(id, storeId) {
        expect(storeId).toBe("552105918");
        return { ...price(id), storeId: id === "6415712506032" ? "552105918" : "513971200" };
      },
      search: async () => ({ items: [], partial: false }),
    });
    const body = suggestStoreProducts.body.parse({
      storeId: "552105918",
      ingredientIds: [ingredient("milk"), ingredient("egg")],
    });
    const result = await handler({ body } as Parameters<typeof handler>[0]);
    expect(result).toMatchObject({
      items: [{ ingredientId: ingredient("milk"), price: { storeId: "552105918" } }],
      partial: true,
    });
  });
  it("reports total outage through the provider envelope", async () => {
    await expect(
      exercise([ingredient("milk")], async () => {
        throw new Error("upstream");
      }),
    ).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE", status: 503 });
  });
  it("registers authenticated routes without reaching the provider for anonymous requests", async () => {
    let calls = 0;
    const app = await buildApp({
      config: testConfig(),
      db: fakeDb(),
      captureQueue: createNoopCaptureQueue(),
      grocer: {
        async find() {
          calls++;
          return { items: [], total: 0 };
        },
        async locate() {
          calls++;
          throw new Error("unexpected lookup");
        },
        async search() {
          calls++;
          return { items: [], partial: false };
        },
        async lookup() {
          calls++;
          return null;
        },
      },
    });
    try {
      for (const [url, payload] of [
        ["/v1/stores/s-kaupat/locations", { query: "Helsinki" }],
        ["/v1/stores/s-kaupat/location", { storeId: "552105918", slug: "alepa-kamppi" }],
        ["/v1/stores/s-kaupat/suggestions", { ingredientIds: [ingredient("milk")] }],
        ["/v1/stores/s-kaupat/search", { query: "maito" }],
        ["/v1/ingredients/shopping", { lines: [{ ingredientId: null, name: "milk" }] }],
      ] as const) {
        const result = await app.inject({ method: "POST", url, payload });
        expect(result.statusCode).toBe(401);
      }
      expect(calls).toBe(0);
    } finally {
      await app.close();
    }
  });
});

describe("Finnish name fallback", () => {
  const storeId = "552105918";
  const request = async (
    names: Record<string, string>,
    search: StorePort["search"],
    lookup: StorePort["lookup"] = async () => null,
  ) => {
    const handler = suggestProductsHandler({ search, lookup });
    const body = suggestStoreProducts.body.parse({
      storeId,
      ingredientIds: [...Object.keys(names), ...Object.keys(names)],
      finnishNames: names,
    });
    return handler({ body } as Parameters<typeof handler>[0]);
  };
  it("checks the full name and selected branch, and never marks a search result curated", async () => {
    const calls: string[] = [];
    const id = ingredient("zucchini");
    const result = await request({ [id]: "kesäkurpitsa" }, async (q, store, options) => {
      calls.push(q);
      expect([store, options?.limit]).toEqual([storeId, 2]);
      return {
        items: [
          { ...price("123"), name: "Kesäkurpitsa", storeId: "513971200" },
          { ...price("234"), name: "Kesäkurpitsasalaatti", storeId },
          { ...price("345"), name: "Kotimaista Kesäkurpitsa", storeId },
        ],
        partial: false,
      };
    });
    expect(calls).toEqual(["kesäkurpitsa"]);
    expect(result).toMatchObject({
      partial: false,
      items: [{ ingredientId: id, needsConfirmation: true, price: { productId: "345" } }],
    });
  });
  it("uses a fallback only for missing references, retaining verified offers when search fails", async () => {
    const first = ingredient("egg"),
      other = ingredient("milk");
    const result = await request(
      { [first]: "kananmuna", [other]: "maito" },
      async (q) => {
        if (q === "kananmuna") throw new Error("unexpected lookup");
        return { items: [{ ...price("345"), name: "Kauramaito", storeId }], partial: false };
      },
      async (id) => (id === "6414893096523" ? { ...price(id), storeId } : null),
    );
    expect(result).toEqual({
      partial: true,
      items: [{ ingredientId: first, price: { ...price("6414893096523"), storeId } }],
    });
  });
});

it("ignores flavours on prepared foods and keeps the distinct milk references verified", async () => {
  const milk = ingredient("whole_milk"),
    salt = ingredient("sea_salt"),
    curd = ingredient("skyr"),
    leek = ingredient("leek");
  const handler = suggestProductsHandler({
    lookup: async (id) => price(id),
    search: async (q) => ({
      partial: false,
      items: [
        {
          ...price("123"),
          name:
            q === "merisuola"
              ? "Coop riisikakut merisuola 100 g"
              : q === "skyr"
                ? "Skyr Toffee 400 g"
                : "Purjo",
        },
      ],
    }),
  });
  const body = {
    ingredientIds: [milk, salt, curd, leek],
    finnishNames: { [salt]: "merisuola", [curd]: "skyr", [leek]: "purjo" },
  };
  expect(await handler({ body } as Parameters<typeof handler>[0])).toEqual({
    partial: true,
    items: [
      { ingredientId: milk, price: price("6415712506117") },
      { ingredientId: leek, price: { ...price("123"), name: "Purjo" }, needsConfirmation: true },
    ],
  });
  const seedIds = new Set(readCatalogSeed().ingredients.map((i) => ingredient(i.key)));
  for (const [id, sku] of suggestedProducts) {
    expect(seedIds.has(id), sku).toBe(true);
    expect(sku).toMatch(/^\d{13}$/);
  }
  expect(new Set(suggestedProducts.values()).size).toBe(suggestedProducts.size);
});
