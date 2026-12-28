import { findStores, locateStore, type StorePrice, sKaupatId } from "@forkcast/core/contracts";
import type { SKaupatDirectory, StorePort } from "./port";
import { parseStoreDirectory, parseStoreLocation } from "./s-kaupat-directory";
import {
  createProductIndex,
  type ProductEntry,
  productEntries,
  productMaps,
  productNumber,
} from "./s-kaupat-index";
import { parseSKaupatProduct } from "./s-kaupat-product";

const ORIGIN = "https://www.s-kaupat.fi";
const HOUR = 3600000;
type Read = (url: string, options: RequestInit) => Promise<Response>;

const readText = async (response: Response, limit: number): Promise<string> => {
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error("Store resource unavailable");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let length = 0;
  let text = "";
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) return text + decoder.decode();
    length += chunk.value.byteLength;
    if (length > limit) {
      await reader.cancel();
      throw new Error("Store response too large");
    }
    text += decoder.decode(chunk.value, { stream: true });
  }
};

const loadPage = async (read: Read, path: string, signal: AbortSignal, id?: string) => {
  const options = { signal, redirect: "manual", credentials: "omit" } as const;
  const response = await read(ORIGIN + path, options);
  const store = /^\/myymala\/[a-z0-9-]+\/(\d{9})$/.exec(path)?.[1];
  if ((id || store) && [301, 302, 307, 308].includes(response.status)) {
    await response.body?.cancel();
    const url = new URL(response.headers.get("location") ?? "", ORIGIN);
    if (
      url.origin !== ORIGIN ||
      !(store ? /^\/myymala\/[a-z0-9-]+\/\d{9}$/ : /^\/tuote\/[a-z0-9-]+\/\d{8,14}$/).test(
        url.pathname,
      ) ||
      !url.pathname.endsWith(`/${store ?? id}`)
    ) {
      throw new Error("Unexpected catalog redirect");
    }
    return readText(
      await read(ORIGIN + url.pathname + new URL(path, ORIGIN).search, options),
      2000000,
    );
  }
  return readText(response, path.startsWith("/sitemap") ? 8000000 : 2000000);
};

const loadIndex = async (read: Read) => {
  const signal = AbortSignal.timeout(12000);
  const paths = productMaps(await loadPage(read, "/sitemap_index.xml", signal));
  const entries: ProductEntry[] = [];
  for (const path of paths) {
    const page = productEntries(await loadPage(read, path, signal));
    if (page.length === 0) throw new Error("Empty store sitemap");
    entries.push(...page);
  }
  if (entries.length === 0) throw new Error("Missing store sitemap");
  return createProductIndex(entries);
};

interface Cached<T> {
  readonly expires: number;
  readonly pending: Promise<T>;
}
const memoize = <T>(limit: number, ttl: number, loader: (id: string) => Promise<T>) => {
  const cache = new Map<string, Cached<T>>();
  return (key: string, refresh = false) => {
    const hit = cache.get(key);
    if (!refresh && hit && hit.expires > Date.now()) return hit.pending;
    if (!hit && cache.size >= limit) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    const pending = loader(key).catch((err: unknown) => {
      if (cache.get(key)?.pending === pending) cache.delete(key);
      throw err;
    });
    cache.set(key, { pending, expires: Date.now() + ttl });
    return pending;
  };
};

export const createSKaupat = (read: Read = fetch): StorePort & SKaupatDirectory => {
  const index = memoize(1, 24 * HOUR, () => loadIndex(read));
  const directory = memoize(128, HOUR, async (path) =>
    parseStoreDirectory(await loadPage(read, path, AbortSignal.timeout(6000))),
  );
  const location = memoize(256, 24 * HOUR, async (path) =>
    parseStoreLocation(
      await loadPage(read, path, AbortSignal.timeout(6000)),
      path.slice(path.lastIndexOf("/") + 1),
    ),
  );
  const product = memoize(512, HOUR, async (key) => {
    const [id, storeId] = key.split(":");
    if (!id) return null;
    const path = `/tuote/${id}${storeId ? `?storeId=${storeId}` : ""}`;
    const html = await loadPage(read, path, AbortSignal.timeout(5000), id);
    const price = parseSKaupatProduct(html, id, new Date().toISOString());
    return !storeId || price?.storeId === storeId ? price : null;
  });
  const lookup = async (id: string, storeId?: string, refresh = false) => {
    if (!/^\d{8,14}$/.test(id)) return null;
    return product(storeId === undefined ? id : `${id}:${sKaupatId.parse(storeId)}`, refresh);
  };
  return {
    lookup,
    async find(query, chain) {
      const input = findStores.body.parse({ query, chain });
      const filter = input.chain ? `/${input.chain}` : "";
      const term = input.query ? `?query=${encodeURIComponent(input.query)}` : "";
      return directory(`/myymalat${filter}${term}`);
    },
    async locate(storeId, slug) {
      const input = locateStore.body.parse({ storeId, slug });
      return location(`/myymala/${input.slug}/${input.storeId}`);
    },
    async search(query, storeId, options) {
      const id = productNumber(query);
      if (!id && (query.includes("://") || /^\d+$/.test(query)))
        return { items: [], partial: false };
      const ids = id ? [id] : (await index("products"))(query, options?.limit);
      const items: StorePrice[] = [];
      let failed = 0;
      for (let i = 0; i < ids.length; i += 2) {
        const responses = await Promise.allSettled(
          ids
            .slice(i, i + 2)
            .map((gtin) => lookup(gtin, storeId, id !== null && options?.refresh === true)),
        );
        for (const response of responses) {
          if (response.status === "rejected") failed++;
          else if (response.value) items.push(response.value);
        }
      }
      if (failed && failed === ids.length) throw new Error("Store prices unavailable");
      return { items, partial: items.length !== ids.length };
    },
  };
};
