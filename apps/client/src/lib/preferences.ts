import { create } from "zustand";
import { kvStorage } from "./storage/kv";

type Theme = "system" | "light" | "dark";
interface Preferences {
  theme: Theme;
  compact: boolean;
  haptics: boolean;
  keepAwake: boolean;
  includeOptional: boolean;
  servings: number | null;
  rememberSearches: boolean;
}

const key = "preferences.v1";
export const defaultPreferences: Preferences = {
  theme: "system",
  compact: false,
  haptics: true,
  keepAwake: true,
  includeOptional: false,
  servings: null,
  rememberSearches: true,
};

export const readPreferences = (raw: string | null, legacyLayout: string | null): Preferences => {
  const fallback = { ...defaultPreferences, compact: legacyLayout === "list" };
  if (!raw) return fallback;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return fallback;
    const valid = { ...fallback };
    if ("theme" in value && (value.theme === "dark" || value.theme === "light"))
      valid.theme = value.theme;
    for (const k of [
      "compact",
      "haptics",
      "keepAwake",
      "includeOptional",
      "rememberSearches",
    ] as const) {
      const field = Reflect.get(value, k);
      if (typeof field === "boolean") valid[k] = field;
    }
    if (
      "servings" in value &&
      typeof value.servings === "number" &&
      Number.isInteger(value.servings) &&
      value.servings >= 1 &&
      value.servings <= 24
    )
      valid.servings = value.servings;
    return valid;
  } catch {
    return fallback;
  }
};

export const usePreferences = create<Preferences>(() =>
  readPreferences(kvStorage.getItem(key), kvStorage.getItem("library.display")),
);
export const updatePreferences = (patch: Partial<Preferences>) => {
  usePreferences.setState(patch);
  kvStorage.setItem(key, JSON.stringify(usePreferences.getState()));
};
