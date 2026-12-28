import {
  deleteDeviceSelf,
  getMeta,
  type Meta,
  type Platform,
  postPairingClaim,
} from "@forkcast/core/contracts";
import { type ApiClient, isApiError, normalizeBaseUrl } from "../../lib/api/client";
import type { Session } from "../../lib/api/session-store";
import { strings } from "../../lib/strings";

export interface PairingTarget {
  readonly server: string;
  readonly code: string;
}

const isHttpUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

/** Parses `forkcast://pair?server=<url>&code=<code>`. Returns null for anything else. */
export const parsePairingUrl = (input: string): PairingTarget | null => {
  const match = /^forkcast:\/\/pair\/?\?(.*)$/i.exec(input.trim());
  if (match === null) return null;
  const params = new URLSearchParams(match[1]);
  const server = params.get("server")?.trim() ?? "";
  const code = params.get("code")?.trim() ?? "";
  if (code === "" || !isHttpUrl(server)) return null;
  return { server: normalizeBaseUrl(server), code };
};

/** Validates the manual fields. A bare host gets `https://`. */
export const manualPairingTarget = (server: string, code: string): PairingTarget | null => {
  const trimmed = server.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const cleanCode = code.trim();
  if (trimmed === "" || cleanCode === "" || !isHttpUrl(withScheme)) return null;
  return { server: normalizeBaseUrl(withScheme), code: cleanCode };
};

/** A pairing link pasted into any field wins over the manual server and code fields. */
export const resolvePairingTarget = (fields: {
  readonly link: string;
  readonly server: string;
  readonly code: string;
}): PairingTarget | null => {
  for (const value of [fields.link, fields.code, fields.server]) {
    const target = parsePairingUrl(value);
    if (target !== null) return target;
  }
  if (fields.link.trim() !== "") return null;
  return manualPairingTarget(fields.server, fields.code);
};

export const hostOf = (server: string): string => {
  try {
    return new URL(server).host;
  } catch {
    return server;
  }
};

export const toPlatform = (os: string): Platform => {
  if (os === "ios" || os === "android" || os === "web") return os;
  return "other";
};

export const fetchMeta = (api: ApiClient): Promise<Meta> => api.call(getMeta);

export const unpairDevice = async ({
  api,
  signOut,
}: {
  api: ApiClient;
  signOut: () => Promise<void>;
}) => {
  try {
    await api.call(deleteDeviceSelf);
  } catch (error) {
    if (!isApiError(error) || error.status !== 401 || error.code !== "UNAUTHENTICATED") throw error;
  }
  await signOut();
};

export const claimDevice = async (
  api: ApiClient,
  meta: Meta,
  input: { readonly code: string; readonly deviceName: string; readonly platform: Platform },
): Promise<Session> => {
  const result = await api.call(postPairingClaim, { body: input });
  return {
    serverUrl: api.baseUrl,
    token: result.token,
    deviceId: result.deviceId,
    instanceId: meta.instanceId,
  };
};

/** French message for any failure of the pairing flow, chosen by error code. */
export const pairingErrorMessage = (error: unknown): string => {
  if (!isApiError(error)) return strings.errors.generic;
  switch (error.code) {
    case "PAIRING_CODE_INVALID":
    case "RATE_LIMITED":
    case "VALIDATION":
    case "CLIENT_TOO_OLD":
    case "NETWORK":
      return strings.errors[error.code];
    case "NOT_FOUND":
      return strings.errors.NETWORK;
    default:
      return strings.errors.generic;
  }
};
