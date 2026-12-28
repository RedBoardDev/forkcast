import { Platform } from "react-native";

const memoryFallback = new Map<string, string>();

interface KvBackend {
  getItemSync(key: string): string | null;
  setItemSync(key: string, value: string): void;
  removeItemSync(key: string): void;
}

const loadNativeKv = (): KvBackend | null => {
  if (Platform.OS === "web") return null;
  try {
    // Loaded lazily so Jest and web environments without native SQLite fall back cleanly.
    const mod = require("expo-sqlite/kv-store") as { default?: KvBackend } & Partial<KvBackend>;
    const candidate = mod.default ?? mod;
    if (
      typeof candidate.getItemSync === "function" &&
      typeof candidate.setItemSync === "function" &&
      typeof candidate.removeItemSync === "function"
    ) {
      return candidate as KvBackend;
    }
    return null;
  } catch {
    return null;
  }
};

const nativeKv = loadNativeKv();

export const kvStorage = {
  getItem: (key: string): string | null => {
    if (nativeKv !== null) {
      try {
        return nativeKv.getItemSync(key);
      } catch {
        return memoryFallback.get(key) ?? null;
      }
    }
    return memoryFallback.get(key) ?? null;
  },
  setItem: (key: string, value: string): void => {
    memoryFallback.set(key, value);
    if (nativeKv !== null) {
      try {
        nativeKv.setItemSync(key, value);
      } catch {
        // Keep in-memory copy if native store fails.
      }
    }
  },
  removeItem: (key: string): void => {
    memoryFallback.delete(key);
    if (nativeKv !== null) {
      try {
        nativeKv.removeItemSync(key);
      } catch {
        // Ignore native removal failure.
      }
    }
  },
};
