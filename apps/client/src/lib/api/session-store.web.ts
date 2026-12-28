export interface Session {
  readonly serverUrl: string;
  readonly token: string;
  readonly instanceId: string;
  readonly deviceId: string;
}

const KEY = "forkcast.session";

let memorySession: Session | null = null;
let memoryAuthoritative = false;

const isSession = (value: unknown): value is Session => {
  if (typeof value !== "object" || value === null) return false;
  const record: Record<string, unknown> = { ...value };
  return ["serverUrl", "token", "instanceId", "deviceId"].every(
    (key) => typeof record[key] === "string",
  );
};

const readBrowserStorage = (): Storage | null => {
  try {
    if (typeof globalThis.sessionStorage !== "undefined") {
      return globalThis.sessionStorage;
    }
  } catch {
    // Fall through to localStorage / memory fallback when sessionStorage is blocked.
  }
  try {
    if (typeof globalThis.localStorage !== "undefined") {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
};

export const loadSession = async (): Promise<Session | null> => {
  if (memoryAuthoritative) return memorySession;
  const store = readBrowserStorage();
  if (store === null) return memorySession;
  let raw: string | null = null;
  try {
    raw = store.getItem(KEY);
  } catch {
    return memorySession;
  }
  if (raw === null) return memorySession;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isSession(parsed)) return null;
    memorySession = parsed;
    return parsed;
  } catch {
    return null;
  }
};

export const saveSession = async (session: Session): Promise<void> => {
  memorySession = session;
  const store = readBrowserStorage();
  if (store === null) {
    memoryAuthoritative = true;
    return;
  }
  try {
    store.setItem(KEY, JSON.stringify(session));
    memoryAuthoritative = false;
  } catch {
    // Keep authoritative in-memory session if browser storage is full or disabled.
    memoryAuthoritative = true;
  }
};

export const clearSession = async (): Promise<void> => {
  memorySession = null;
  const store = readBrowserStorage();
  if (store === null) {
    memoryAuthoritative = true;
    return;
  }
  try {
    store.removeItem(KEY);
    memoryAuthoritative = false;
  } catch {
    memoryAuthoritative = true;
  }
};
