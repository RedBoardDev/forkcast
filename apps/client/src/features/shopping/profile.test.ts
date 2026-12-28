import type { ShoppingProfile, SKaupatStore, StorePrice } from "@forkcast/core/contracts";
import { emptyBasket, extraSource, summarize } from "./basket";
import { manualPrice } from "./price";
import { acceptsOffer, customStore, readProfile, storeKey, updateProfile } from "./profile";

const market: SKaupatStore = {
  provider: "s-kaupat",
  id: "626131668",
  name: "S-market Kaleva",
  address: "Tampere",
  slug: "s-market-kaleva",
  chain: "s-market",
  coordinates: { latitude: 61.49427, longitude: 23.812955 },
};
const alepa: SKaupatStore = {
  ...market,
  id: "552105918",
  name: "Alepa Kamppi",
  chain: "alepa",
  slug: "alepa-kamppi",
};
const local = customStore("Lidl", "Keskusta");
const createOffer = (store: SKaupatStore): StorePrice => {
  const base = manualPrice("Poulet", "300", "2,49", "g", false, store.name, store.id);
  if (!base) throw new Error("Missing test price");
  return { ...base, source: "s-kaupat", productId: "6414891801020" };
};
const pick = (profile: ShoppingProfile, store: ShoppingProfile["store"]) =>
  updateProfile(profile, { kind: "store", store });
const offer = createOffer(market);
const source = extraSource("300 g poulet", "extra:1", null);
const key = "line:extra:1";
const start = updateProfile(readProfile(null), { kind: "add", source, units: [] });
const priced = updateProfile(pick(start, market), { kind: "price", key, price: offer });

describe("store profiles", () => {
  it("preserves old snapshots as an independent reference selection", () => {
    const snapshot = { ...emptyBasket(), prices: { [key]: offer }, sources: [source] };
    const saved = readProfile(JSON.stringify(snapshot));
    expect(saved).toMatchObject({ ...snapshot, store: null, recentStores: [] });
    expect(pick(saved, alepa).prices).toEqual({});
    expect(pick(pick(saved, alepa), null).prices).toEqual(snapshot.prices);
    expect(readProfile("{")).toEqual(readProfile(null));
  });
  it("keeps the list and pantry, resets purchase ticks and restores the correct prices after restart", () => {
    const item = summarize(priced).items[0];
    if (!item) throw new Error("Missing item");
    const checked = updateProfile(priced, { kind: "check", item });
    expect(pick(checked, market).checked).toHaveLength(1);
    const other = pick(checked, alepa);
    expect(other.checked).toEqual([]);
    expect(other.sources).toEqual(priced.sources);
    expect(other.prices).toEqual({});
    const home = updateProfile(other, { kind: "home", item });
    const restored = pick(readProfile(JSON.stringify(home)), market);
    expect(restored.prices[key]).toEqual(offer);
    expect(restored.recentStores).toEqual([market, alepa]);
    expect(restored.atHome).toHaveLength(1);
  });
  it("rejects foreign quotes on either write path and when reading cached data", () => {
    const foreign = createOffer(alepa);
    expect(acceptsOffer(local, foreign)).toBe(false);
    expect(updateProfile(priced, { kind: "price", key, price: foreign })).toBe(priced);
    expect(
      updateProfile(priced, { kind: "suggestions", prices: { other: foreign } }).prices,
    ).toEqual(priced.prices);
    expect(readProfile(JSON.stringify({ ...priced, store: alepa })).prices).toEqual({});
  });
  it("keys manual prices by the store and address, without mixing them with S-kaupat", () => {
    const first = pick(priced, local);
    const a = manualPrice("Poulet", "500", "3,10", "g", false, local.name, local.id);
    const filled = updateProfile(first, { kind: "price", key, price: a });
    const second = pick(filled, customStore("Lidl", "Itäkeskus"));
    expect(second.prices).toEqual({});
    expect(pick(second, customStore(" LIDL  ", "keskusta")).prices[key]).toEqual(a);
    expect(pick(second, market).prices[key]).toEqual(offer);
    const reset = updateProfile(filled, { kind: "resetPrices" });
    expect(reset.prices).toEqual({});
    expect(pick(reset, market).prices[key]).toEqual(offer);
  });
  it("forgets an inactive store and its prices without touching another store", () => {
    const saved = pick(priced, local);
    const next = updateProfile(saved, { kind: "forgetStore", store: market });
    expect(next.store).toEqual(local);
    expect(next.recentStores).toEqual([local]);
    expect(next.otherPrices[storeKey(market)]).toBeUndefined();
    expect(pick(next, market).prices).toEqual({});
  });
  it("removes obsolete manual line prices from every branch on clear or removal", () => {
    const saved = pick(priced, local);
    for (const action of [{ kind: "clear" }, { kind: "remove", id: "extra:1" }] as const) {
      const result = updateProfile(saved, action);
      expect(result.sources).toEqual([]);
      expect(result.store).toEqual(local);
      expect(pick(result, market).prices).toEqual({});
    }
  });
});
