import { kvStorage } from "../storage/kv.web";
import { clearSession, loadSession, type Session, saveSession } from "./session-store.web";

const createMemoryStorage = (options: { readonly throwOnSet?: boolean } = {}): Storage => {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => {
      map.clear();
    },
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => [...map.keys()][index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      if (options.throwOnSet) {
        throw new Error("QuotaExceededError");
      }
      map.set(key, value);
    },
  };
};

describe("session-store.web", () => {
  const sampleSession: Session = {
    serverUrl: "https://cook.example.com",
    token: "fixture-session-token",
    instanceId: "inst-web-1",
    deviceId: "dev-web-1",
  };

  afterEach(async () => {
    Object.defineProperty(globalThis, "sessionStorage", {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
    await clearSession();
  });

  it("saves, loads, and clears web sessions without invoking ExpoSecureStore", async () => {
    const store = createMemoryStorage();
    Object.defineProperty(globalThis, "sessionStorage", {
      value: store,
      configurable: true,
      writable: true,
    });

    await clearSession();
    expect(await loadSession()).toBeNull();

    await saveSession(sampleSession);
    expect(await loadSession()).toEqual(sampleSession);

    await clearSession();
    expect(await loadSession()).toBeNull();
  });

  it("returns null on corrupt JSON in sessionStorage", async () => {
    const store = createMemoryStorage();
    store.setItem("forkcast.session", "{not-json");
    Object.defineProperty(globalThis, "sessionStorage", {
      value: store,
      configurable: true,
      writable: true,
    });

    await clearSession();
    store.setItem("forkcast.session", "{not-json");
    expect(await loadSession()).toBeNull();
  });

  it("falls back to authoritative in-memory session when browser storage throws QuotaExceededError", async () => {
    const throwingStore = createMemoryStorage({ throwOnSet: true });
    Object.defineProperty(globalThis, "sessionStorage", {
      value: throwingStore,
      configurable: true,
      writable: true,
    });

    await saveSession(sampleSession);
    expect(await loadSession()).toEqual(sampleSession);

    await clearSession();
    expect(await loadSession()).toBeNull();
  });
});

describe("kv.web quota fallback", () => {
  it("prefers newer in-memory value after a quota-full localStorage.setItem failure", () => {
    const staleMap = new Map<string, string>([["recent", "stale-value"]]);
    let failWrites = true;
    const quotaStore: Storage = {
      get length() {
        return staleMap.size;
      },
      clear: () => staleMap.clear(),
      getItem: (key: string) => staleMap.get(key) ?? null,
      key: (index: number) => [...staleMap.keys()][index] ?? null,
      removeItem: (key: string) => {
        if (failWrites) throw new Error("QuotaExceededError");
        staleMap.delete(key);
      },
      setItem: (key: string, value: string) => {
        if (failWrites) throw new Error("QuotaExceededError");
        staleMap.set(key, value);
      },
    };

    Object.defineProperty(globalThis, "localStorage", {
      value: quotaStore,
      configurable: true,
      writable: true,
    });

    expect(kvStorage.getItem("recent")).toBe("stale-value");

    // Write fails in localStorage: future reads must see the newer memory value, NOT stale storage.
    kvStorage.setItem("recent", "fresh-memory-value");
    expect(kvStorage.getItem("recent")).toBe("fresh-memory-value");

    // Removal fails in localStorage: future reads must see null, NOT stale storage.
    kvStorage.removeItem("recent");
    expect(kvStorage.getItem("recent")).toBeNull();

    // Once localStorage recovers, writes sync back normally.
    failWrites = false;
    kvStorage.setItem("recent", "persisted-again");
    expect(staleMap.get("recent")).toBe("persisted-again");
    expect(kvStorage.getItem("recent")).toBe("persisted-again");
  });
});
