import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useSession } from "../../lib/api/session";
import { kvStorage } from "../../lib/storage/kv";
import { readProfile, type ShoppingAction, storeKey, updateProfile } from "./profile";

const createBasketStore = (instanceId: string) => {
  const key = `shopping.v1.${instanceId}`;
  let state = readProfile(kvStorage.getItem(key));
  const listeners = new Set<() => void>();
  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    snapshot: () => state,
    dispatch: (action: ShoppingAction) => {
      state = updateProfile(state, action);
      kvStorage.setItem(key, JSON.stringify(state));
      for (const listener of listeners) listener();
    },
  };
};

const stores = new Map<string, ReturnType<typeof createBasketStore>>();
export const useBasket = () => {
  const { state } = useSession();
  const id = state.status === "paired" ? state.session.instanceId : "";
  const store = useMemo(() => {
    const current = stores.get(id) ?? createBasketStore(id);
    stores.set(id, current);
    return current;
  }, [id]);
  const basket = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  const scope = storeKey(basket.store);
  const dispatch = useCallback(
    (action: ShoppingAction) => {
      if (
        (action.kind === "price" ||
          action.kind === "suggestions" ||
          action.kind === "resetPrices") &&
        scope !== storeKey(store.snapshot().store)
      )
        return;
      store.dispatch(action);
    },
    [scope, store],
  );
  return { basket, dispatch };
};
