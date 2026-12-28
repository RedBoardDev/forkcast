import { z } from "zod";

/**
 * Pure platform-neutral HTTP(S) URL validator (no DOM or Node `URL` dependency).
 * Rejects non-http(s) schemes (javascript:, file:, data:, etc.) and embedded credentials (user:pass@).
 */
const hasControlOrWhitespace = (value: string): boolean => {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) return true;
  }
  return /\s/.test(value);
};

export const isSafeHttpUrl = (value: string): boolean => {
  const trimmed = value.trim();
  if (trimmed === "" || trimmed.length > 2048 || hasControlOrWhitespace(trimmed)) {
    return false;
  }
  const match = /^(https?):\/\/([^/?#]+)(\/[^?#]*)?(?:\?[^#]*)?(?:#.*)?$/i.exec(trimmed);
  if (match === null) return false;

  const authority = match[2] ?? "";
  // Reject embedded userinfo credentials (e.g. https://user:pass@example.com)
  if (authority.includes("@")) return false;

  let hostname: string;
  let port = "";
  if (authority.startsWith("[")) {
    const closeIdx = authority.indexOf("]");
    if (closeIdx <= 1) return false;
    hostname = authority.slice(1, closeIdx);
    const rest = authority.slice(closeIdx + 1);
    if (rest.startsWith(":")) port = rest.slice(1);
    else if (rest !== "") return false;
  } else {
    const colonIdx = authority.lastIndexOf(":");
    if (colonIdx !== -1) {
      hostname = authority.slice(0, colonIdx);
      port = authority.slice(colonIdx + 1);
    } else {
      hostname = authority;
    }
  }

  if (hostname === "" || hostname.startsWith(".") || hostname.endsWith(".")) return false;
  if (port !== "") {
    if (!/^\d{1,5}$/.test(port)) return false;
    const portNum = Number(port);
    if (portNum < 1 || portNum > 65535) return false;
  }
  return true;
};

export const httpUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine(isSafeHttpUrl, "Must be a credential-free http(s) URL");
