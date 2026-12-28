import {
  type ShoppingProfile,
  type ShoppingStore,
  type StorePrice,
  shoppingProfileSchema,
} from "@forkcast/core/contracts";
import { changeBasket, readBasket, retainPrices } from "./basket";

export const storeKey = (store: ShoppingStore | null) =>
  store ? `${store.provider}:${store.id}` : "reference";

export const customStore = (name: string, address: string): ShoppingStore => ({
  provider: "manual",
  name: name.trim(),
  address: address.trim(),
  id: JSON.stringify([name, address].map((s) => s.trim().replace(/\s+/g, " ").toLowerCase())),
});

export const acceptsOffer = (store: ShoppingStore | null, price: StorePrice) =>
  price.source === "s-kaupat" &&
  (!store || (store.provider === "s-kaupat" && store.id === price.storeId));

const matchesStore = (store: ShoppingStore | null, price: StorePrice) =>
  price.source === "manual"
    ? (store?.id ?? "manual") === price.storeId
    : acceptsOffer(store, price);

const validPrices = (store: ShoppingStore | null, prices: ShoppingProfile["prices"]) =>
  Object.fromEntries(Object.entries(prices).filter(([, p]) => matchesStore(store, p)));

export const readProfile = (raw: string | null): ShoppingProfile => {
  if (raw) {
    try {
      const profile = shoppingProfileSchema.safeParse(JSON.parse(raw));
      if (profile.success)
        return { ...profile.data, prices: validPrices(profile.data.store, profile.data.prices) };
    } catch {}
  }
  return { ...readBasket(raw), prices: {}, store: null, recentStores: [], otherPrices: {} };
};

type BasketAction = Parameters<typeof changeBasket>[1];
export type ShoppingAction =
  | BasketAction
  | { kind: "store"; store: ShoppingStore | null }
  | { kind: "resetPrices" }
  | { kind: "forgetStore"; store: ShoppingStore };

const selectStore = (profile: ShoppingProfile, store: ShoppingStore | null): ShoppingProfile => {
  const key = storeKey(store);
  const old = storeKey(profile.store);
  const recentStores = store
    ? [store, ...profile.recentStores.filter((s) => storeKey(s) !== key)]
    : profile.recentStores;
  if (key === old) return { ...profile, store, recentStores };
  const otherPrices = { ...profile.otherPrices };
  if (Object.keys(profile.prices).length) otherPrices[old] = profile.prices;
  const prices = validPrices(store, otherPrices[key] ?? {});
  delete otherPrices[key];
  return { ...profile, store, recentStores, otherPrices, prices, checked: [] };
};

export const updateProfile = (
  profile: ShoppingProfile,
  action: ShoppingAction,
): ShoppingProfile => {
  if (action.kind === "store") return selectStore(profile, action.store);
  if (action.kind === "resetPrices") return { ...profile, prices: {}, checked: [] };
  if (action.kind === "forgetStore") {
    const key = storeKey(action.store);
    if (key === storeKey(profile.store)) return profile;
    const otherPrices = { ...profile.otherPrices };
    delete otherPrices[key];
    return {
      ...profile,
      otherPrices,
      recentStores: profile.recentStores.filter((s) => storeKey(s) !== key),
    };
  }
  if (action.kind === "price" && action.price && !matchesStore(profile.store, action.price))
    return profile;
  const next = changeBasket(
    profile,
    action.kind === "suggestions"
      ? { ...action, prices: validPrices(profile.store, action.prices) }
      : action,
  );
  const result = { ...profile, ...next };
  if (action.kind === "remove" || action.kind === "clear") {
    result.otherPrices = Object.fromEntries(
      Object.entries(profile.otherPrices).map(([key, prices]) => [
        key,
        retainPrices(prices, result.sources),
      ]),
    );
  }
  return result;
};
