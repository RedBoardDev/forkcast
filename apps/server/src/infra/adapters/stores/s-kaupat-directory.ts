import { coordinatesSchema, type SKaupatStore, sKaupatStoreSchema } from "@forkcast/core/contracts";
import { z } from "zod";
import { publicCatalog } from "./s-kaupat-page";

const text = z.object({ default: z.string().nullish() });
const location = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  brand: z.string(),
  location: z.object({
    address: z
      .object({
        street: text.nullish(),
        postcode: z.string().nullish(),
        postcodeName: text.nullish(),
      })
      .nullish(),
    coordinates: z.object({ lat: z.string(), lon: z.string() }).nullish(),
  }),
});
const searchPage = z.object({
  totalCount: z.int().nonnegative(),
  stores: z.array(z.object({ __ref: z.string().regex(/^StoreInfo:\d+$/) })),
});

const readStore = (value: unknown): SKaupatStore | null => {
  const raw = location.safeParse(value);
  if (!raw.success) return null;
  const {
    id,
    name,
    slug,
    brand,
    location: { address, coordinates },
  } = raw.data;
  const town = [address?.postcode, address?.postcodeName?.default].filter(Boolean).join(" ");
  const point =
    coordinates?.lat.trim() && coordinates.lon.trim()
      ? coordinatesSchema.safeParse({
          latitude: Number(coordinates.lat),
          longitude: Number(coordinates.lon),
        })
      : null;
  const store = sKaupatStoreSchema.safeParse({
    id,
    slug,
    name,
    chain: brand,
    provider: "s-kaupat",
    address: [address?.street?.default, town].filter(Boolean).join(", "),
    coordinates: point?.success ? point.data : null,
  });
  return store.success ? store.data : null;
};

export const parseStoreDirectory = (html: string) => {
  const state = publicCatalog(html);
  const root = z.record(z.string(), z.unknown()).parse(state?.ROOT_QUERY);
  const key = Object.keys(root).find((k) => k.startsWith("searchStores:"));
  if (!state || !key) throw new Error("Missing store directory");
  const results = searchPage.parse(root[key]);
  const stores = new Map<string, SKaupatStore>();
  for (const { __ref } of results.stores) {
    const store = readStore(state[__ref]);
    if (store && __ref === `StoreInfo:${store.id}`) stores.set(store.id, store);
  }
  if (results.totalCount && !stores.size) throw new Error("Unreadable store directory");
  return { items: [...stores.values()].slice(0, 24), total: results.totalCount };
};

export const parseStoreLocation = (html: string, id: string) => {
  const state = publicCatalog(html);
  const store = readStore(state?.[`Store:${JSON.stringify({ id })}`]);
  if (store?.id !== id) throw new Error("Unverified store location");
  return store;
};
