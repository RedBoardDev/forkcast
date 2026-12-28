import type { ApiClient } from "../../lib/api/client";
import { captureAddress } from "./share-parser";
import { generateUuidV7 } from "./uuidv7";

export const pastedRecipe = (raw: string) => {
  const value = raw.trim();
  if (!value || /^forkcast:\/\//i.test(value)) return { error: "empty" } as const;
  if (value.length > 100_000) return { error: "tooLarge" } as const;
  const url = captureAddress(value);
  if (!/\s/.test(value) && /^https?:/i.test(value)) {
    return { kind: "url", url: url ?? value, note: "", text: "" } as const;
  }
  if (url && value.length <= 10_000) {
    return { kind: "url", url, note: value, text: "" } as const;
  }
  return { kind: "text", url: url ?? "", note: "", text: value } as const;
};

export const linkFields = (raw: string, note: string) => {
  const value = raw.trim();
  const link = captureAddress(value);
  if (!link || !/\s/.test(value)) return { url: raw, note };
  const combined = note.trim() && note.trim() !== value ? `${note.trim()}\n\n${value}` : value;
  return combined.length > 10_000 ? null : { url: link, note: combined };
};

type Paste = Exclude<ReturnType<typeof pastedRecipe>, { error: string }>;

// Keep clipboard contents out of deep links, browser history and persisted state.
const pending = new WeakMap<ApiClient, { id: string; paste: Paste }>();

export const preparePaste = (api: ApiClient, paste: Paste) => {
  const id = generateUuidV7();
  pending.set(api, { id, paste });
  return id;
};

export const pendingPaste = (api: ApiClient, id: string) => {
  const entry = pending.get(api);
  return entry?.id === id ? entry.paste : undefined;
};

export const clearPaste = (api: ApiClient, id: string) => {
  if (pending.get(api)?.id === id) pending.delete(api);
};
