import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { ERROR_CODES } from "@forkcast/core/contracts";
import { AppError } from "../../../kit/errors/app-error";

export interface LookupAddress {
  readonly address: string;
  readonly family: number;
}

export interface ResolvedTarget {
  readonly url: URL;
  readonly addresses: readonly LookupAddress[];
}

export type DnsLookupFn = (hostname: string) => Promise<readonly LookupAddress[]>;

const defaultDnsLookup: DnsLookupFn = async (hostname) => {
  const results = await lookup(hostname, { all: true, verbatim: true });
  return results;
};

const parseIpv4Octets = (ip: string): readonly [number, number, number, number] | null => {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : -1));
  if (nums.some((n) => n < 0 || n > 255)) return null;
  const [a, b, c, d] = nums;
  if (a === undefined || b === undefined || c === undefined || d === undefined) return null;
  return [a, b, c, d];
};

const isBlockedIpv4 = (ip: string): boolean => {
  const octets = parseIpv4Octets(ip);
  if (octets === null) return true;
  const [a, b, c] = octets;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8 private
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF / TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmark
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast (224/4) & reserved/broadcast (240/4)
  return false;
};

const expandIpv6 = (ip: string): number[] | null => {
  // Handle IPv4-embedded suffix (e.g. ::ffff:127.0.0.1)
  const zoneIdx = ip.indexOf("%");
  const clean = (zoneIdx === -1 ? ip : ip.slice(0, zoneIdx)).toLowerCase();
  const lastColon = clean.lastIndexOf(":");
  let normalized = clean;
  if (lastColon !== -1 && clean.slice(lastColon + 1).includes(".")) {
    const v4 = parseIpv4Octets(clean.slice(lastColon + 1));
    if (v4 === null) return null;
    const hi = ((v4[0] << 8) | v4[1]).toString(16);
    const lo = ((v4[2] << 8) | v4[3]).toString(16);
    normalized = `${clean.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const halves = normalized.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] === "" ? [] : (halves[0]?.split(":") ?? []);
  const right = halves.length === 2 && halves[1] !== "" ? (halves[1]?.split(":") ?? []) : [];
  const missing = halves.length === 2 ? 8 - (left.length + right.length) : 0;
  if (missing < 0 || (halves.length === 1 && left.length !== 8)) return null;

  const groups = [...left, ...Array<string>(missing).fill("0"), ...right];
  if (groups.length !== 8) return null;
  const parsed: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    parsed.push(Number.parseInt(g, 16));
  }
  return parsed;
};

const isBlockedIpv6 = (ip: string): boolean => {
  const groups = expandIpv6(ip);
  if (groups === null) return true;
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = groups;

  // Unspecified :: and loopback ::1
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 && g6 === 0) {
    if (g7 === 0 || g7 === 1) return true;
  }
  // IPv4-mapped ::ffff:0:0/96
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
    const v4 = `${(g6 >> 8) & 0xff}.${g6 & 0xff}.${(g7 >> 8) & 0xff}.${g7 & 0xff}`;
    return isBlockedIpv4(v4);
  }
  // NAT64 well-known prefix 64:ff9b::/96
  if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    const v4 = `${(g6 >> 8) & 0xff}.${g6 & 0xff}.${(g7 >> 8) & 0xff}.${g7 & 0xff}`;
    return isBlockedIpv4(v4);
  }
  // Allow only global unicast 2000::/3 (excluding special-use sub-blocks below).
  if ((g0 & 0xe000) !== 0x2000) return true;
  // Documentation 2001:db8::/32
  if (g0 === 0x2001 && g1 === 0x0db8) return true;
  // Teredo 2001:0::/32
  if (g0 === 0x2001 && g1 === 0x0000) return true;
  // Benchmarking 2001:2::/48
  if (g0 === 0x2001 && g1 === 0x0002 && g2 === 0x0000) return true;
  // ORCHID / deprecated 2001:10::/28, 2001:20::/28
  if (g0 === 0x2001 && (g1 & 0xfff0) === 0x0010) return true;
  // 6to4 2002::/16 (can embed private IPv4)
  if (g0 === 0x2002) return true;

  return false;
};

/** Returns true for loopback, private, link-local, metadata, multicast, or unparseable IPs. */
export const isBlockedIp = (rawIp: string): boolean => {
  const cleaned = rawIp.trim().replace(/^\[|\]$/g, "");
  const version = isIP(cleaned);
  if (version === 4) return isBlockedIpv4(cleaned);
  if (version === 6) return isBlockedIpv6(cleaned);
  return true;
};

const blockedUrlError = (message: string): AppError =>
  new AppError({
    code: ERROR_CODES.UNSUPPORTED_SOURCE,
    status: 422,
    message,
  });

/**
 * Validates URL scheme, forbids embedded credentials, resolves DNS A/AAAA records, and returns
 * BOTH the validated URL and the pinned public addresses so callers can connect without rebinding.
 */
export const resolveSafeTargetUrl = async (
  rawUrl: string,
  lookupFn: DnsLookupFn = defaultDnsLookup,
): Promise<ResolvedTarget> => {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw blockedUrlError("Invalid URL");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw blockedUrlError(`Unsupported URL scheme: ${parsed.protocol}`);
  }
  if (parsed.username !== "" || parsed.password !== "") {
    throw blockedUrlError("URLs with embedded credentials are not allowed");
  }

  const hostname = parsed.hostname
    .replace(/^\[|\]$/g, "")
    .toLowerCase()
    .replace(/\.$/, "");
  if (
    hostname === "" ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    throw blockedUrlError("Target host is not publicly routable");
  }

  const ipVersion = isIP(hostname);
  if (ipVersion !== 0) {
    if (isBlockedIp(hostname)) {
      throw blockedUrlError("Target IP address is not publicly routable");
    }
    return { url: parsed, addresses: [{ address: hostname, family: ipVersion }] };
  }

  let addresses: readonly LookupAddress[];
  try {
    addresses = await lookupFn(hostname);
  } catch (cause) {
    throw new AppError({
      code: ERROR_CODES.UNSUPPORTED_SOURCE,
      status: 422,
      message: "Unable to resolve the recipe host",
      details: {
        retryable:
          cause instanceof Error &&
          "code" in cause &&
          (cause.code === "EAI_AGAIN" || cause.code === "ETIMEOUT" || cause.code === "ETIMEDOUT"),
      },
      cause,
    });
  }

  if (addresses.length === 0) {
    throw blockedUrlError(`No DNS records found for ${hostname}`);
  }
  for (const record of addresses) {
    if (isBlockedIp(record.address)) {
      throw blockedUrlError("Target host resolves to a non-public IP address");
    }
  }
  return { url: parsed, addresses };
};
