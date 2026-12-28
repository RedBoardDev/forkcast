const memoryFallback = new Map<string, string>();
const failedStorageKeys = new Set<string>();

const readWebStorage = (): Storage | null => {
  try {
    return typeof globalThis.localStorage === "undefined" ? null : globalThis.localStorage;
  } catch {
    return null;
  }
};

export const kvStorage = {
  getItem: (key: string): string | null => {
    if (failedStorageKeys.has(key)) {
      return memoryFallback.get(key) ?? null;
    }
    const store = readWebStorage();
    if (store !== null) {
      try {
        return store.getItem(key);
      } catch {
        return memoryFallback.get(key) ?? null;
      }
    }
    return memoryFallback.get(key) ?? null;
  },
  setItem: (key: string, value: string): void => {
    memoryFallback.set(key, value);
    const store = readWebStorage();
    if (store !== null) {
      try {
        store.setItem(key, value);
        failedStorageKeys.delete(key);
      } catch {
        // Prefer in-memory value on future reads so stale quota-full localStorage cannot override it.
        failedStorageKeys.add(key);
      }
    } else {
      failedStorageKeys.add(key);
    }
  },
  removeItem: (key: string): void => {
    memoryFallback.delete(key);
    const store = readWebStorage();
    if (store !== null) {
      try {
        store.removeItem(key);
        failedStorageKeys.delete(key);
      } catch {
        failedStorageKeys.add(key);
      }
    } else {
      failedStorageKeys.add(key);
    }
  },
};
