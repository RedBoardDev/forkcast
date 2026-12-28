import {
  clearRecentSearches,
  pushRecentSearch,
  readRecentSearches,
} from "../features/search/recent-searches";
import {
  defaultPreferences,
  readPreferences,
  updatePreferences,
  usePreferences,
} from "./preferences";
import { kvStorage } from "./storage/kv";

jest.mock("./storage/kv", () => {
  const memory = new Map<string, string>();
  return {
    kvStorage: {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => memory.set(key, value),
      removeItem: (key: string) => memory.delete(key),
    },
  };
});
it("respects the old library layout and ignores broken preferences", () => {
  expect(readPreferences(null, "list").compact).toBe(true);
  expect(readPreferences("{", "grid")).toEqual(defaultPreferences);
  expect(
    readPreferences(
      JSON.stringify({ theme: "red", compact: false, haptics: 1, servings: 25, keepAwake: false }),
      "list",
    ),
  ).toEqual({ ...defaultPreferences, keepAwake: false });
});
it("persists a consistent device configuration and prevents new history when disabled", () => {
  updatePreferences({
    theme: "dark",
    servings: 1,
    includeOptional: true,
    compact: true,
    haptics: false,
  });
  expect(readPreferences(kvStorage.getItem("preferences.v1"), null)).toEqual(
    usePreferences.getState(),
  );
  expect(pushRecentSearch("Soup")).toEqual(["Soup"]);
  clearRecentSearches();
  updatePreferences({ rememberSearches: false });
  expect(pushRecentSearch("Private")).toEqual([]);
  updatePreferences(defaultPreferences);
  expect(readRecentSearches()).toEqual([]);
  expect(usePreferences.getState()).toEqual(defaultPreferences);
});
