import * as SecureStore from "expo-secure-store";

export interface Session {
  readonly serverUrl: string;
  readonly token: string;
  readonly instanceId: string;
  readonly deviceId: string;
}

const KEY = "forkcast.session";

const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
};

const isSession = (value: unknown): value is Session => {
  if (typeof value !== "object" || value === null) return false;
  const record: Record<string, unknown> = { ...value };
  return ["serverUrl", "token", "instanceId", "deviceId"].every(
    (key) => typeof record[key] === "string",
  );
};

export const loadSession = async (): Promise<Session | null> => {
  const raw = await SecureStore.getItemAsync(KEY, options);
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isSession(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

export const saveSession = (session: Session): Promise<void> =>
  SecureStore.setItemAsync(KEY, JSON.stringify(session), options);

export const clearSession = (): Promise<void> => SecureStore.deleteItemAsync(KEY, options);
