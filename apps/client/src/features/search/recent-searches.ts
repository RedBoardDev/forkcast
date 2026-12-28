import { usePreferences } from "../../lib/preferences";
import { kvStorage } from "../../lib/storage/kv";

const RECENT_KEY = "forkcast:recent-searches:v1";
const MAX_RECENT = 8;

export const readRecentSearches = (): string[] => {
  if (!usePreferences.getState().rememberSearches) return [];
  const raw = kvStorage.getItem(RECENT_KEY);
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is string => typeof entry === "string" && entry.trim() !== "",
    );
  } catch {
    return [];
  }
};

export const pushRecentSearch = (term: string): string[] => {
  if (!usePreferences.getState().rememberSearches) return [];
  const normalized = term.trim();
  if (normalized === "") return readRecentSearches();
  const next = [
    normalized,
    ...readRecentSearches().filter((entry) => entry.toLowerCase() !== normalized.toLowerCase()),
  ].slice(0, MAX_RECENT);
  kvStorage.setItem(RECENT_KEY, JSON.stringify(next));
  return next;
};

export const clearRecentSearches = (): void => {
  kvStorage.removeItem(RECENT_KEY);
};
