import { SOURCE_KINDS } from "../contracts/recipe";

export type SourceKind = (typeof SOURCE_KINDS)[keyof typeof SOURCE_KINDS];

const TRACKING_PARAM_EXACT: ReadonlySet<string> = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "msclkid",
  "ref",
  "ref_src",
  "ref_url",
  "mc_cid",
  "mc_eid",
]);

const SOCIAL_TRACKING_PARAMS: ReadonlySet<string> = new Set([
  "igshid",
  "igsh",
  "si",
  "feature",
  "pp",
  "ab_channel",
  "_r",
  "_t",
  "is_from_webapp",
  "sender_device",
  "share_id",
  "tt_from",
  "u_code",
  "sec_uid",
  "sp",
  "s",
]);

interface ParsedHttpUrl {
  readonly protocol: "http:" | "https:";
  readonly hostname: string;
  readonly port: string;
  readonly pathname: string;
  readonly queryParams: ReadonlyArray<readonly [string, string]>;
}

const stripCommonSubdomain = (host: string): string => host.replace(/^(?:www\.|m\.|mobile\.)/i, "");

const matchesDomain = (host: string, domain: string): boolean =>
  host === domain || host.endsWith(`.${domain}`);

const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value.replace(/\+/g, " "));
  } catch {
    return value;
  }
};

const parseQuery = (rawQuery: string): Array<readonly [string, string]> => {
  if (rawQuery === "") return [];
  const params: Array<readonly [string, string]> = [];
  for (const part of rawQuery.split("&")) {
    if (part === "") continue;
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) {
      params.push([safeDecode(part), ""]);
    } else {
      params.push([safeDecode(part.slice(0, eqIdx)), safeDecode(part.slice(eqIdx + 1))]);
    }
  }
  return params;
};

/** Pure platform-neutral HTTP(S) URL parser (no DOM or Node `URL` dependency). */
const parseHttpUrl = (rawUrl: string): ParsedHttpUrl | null => {
  const trimmed = rawUrl.trim();
  if (/[\uD800-\uDFFF]/u.test(trimmed)) return null;
  const match = /^(https?):\/\/([^/?#]+)(\/[^?#]*)?(?:\?([^#]*))?(?:#.*)?$/i.exec(trimmed);
  if (match === null) return null;

  const scheme = match[1]?.toLowerCase();
  if (scheme !== "http" && scheme !== "https") return null;
  const protocol: "http:" | "https:" = scheme === "https" ? "https:" : "http:";

  const hostPort = match[2] ?? "";
  if (hostPort === "" || hostPort.includes("@") || hostPort.includes("\\")) return null;

  let hostname: string;
  let port = "";
  if (hostPort.startsWith("[")) {
    const closeIdx = hostPort.indexOf("]");
    if (closeIdx === -1) return null;
    hostname = hostPort.slice(0, closeIdx + 1).toLowerCase();
    const rest = hostPort.slice(closeIdx + 1);
    if (rest.startsWith(":")) port = rest.slice(1);
    else if (rest !== "") return null;
  } else {
    const colonIdx = hostPort.lastIndexOf(":");
    if (colonIdx !== -1) {
      hostname = hostPort.slice(0, colonIdx).toLowerCase();
      port = hostPort.slice(colonIdx + 1);
    } else {
      hostname = hostPort.toLowerCase();
    }
  }

  hostname = hostname.replace(/\.$/, "");
  if (hostname === "" || /\s/.test(hostname)) return null;
  if (port !== "" && (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535))
    return null;

  const pathname = match[3] ?? "/";
  const queryParams = parseQuery(match[4] ?? "");
  return { protocol, hostname, port, pathname, queryParams };
};

const getQueryParam = (parsed: ParsedHttpUrl, key: string): string | null => {
  for (const [k, v] of parsed.queryParams) {
    if (k === key) return v;
  }
  return null;
};

const canonicalizeInstagram = (parsed: ParsedHttpUrl): string | null => {
  const segments = parsed.pathname.split("/").filter((s) => s.length > 0);
  // Matches /p/{code}, /reel/{code}, /reels/{code}, /tv/{code}, or /{user}/reel/{code}, /{user}/p/{code}
  for (let i = 0; i < segments.length - 1; i++) {
    const seg = segments[i]?.toLowerCase();
    const code = segments[i + 1];
    if (
      (seg === "p" || seg === "reel" || seg === "reels" || seg === "tv") &&
      code !== undefined &&
      /^[A-Za-z0-9_-]{5,}$/.test(code)
    ) {
      return `https://instagram.com/p/${code}`;
    }
  }
  return null;
};

const canonicalizeYouTube = (parsed: ParsedHttpUrl, bareHost: string): string | null => {
  const segments = parsed.pathname.split("/").filter((s) => s.length > 0);
  if (bareHost === "youtu.be") {
    const id = segments[0];
    if (id !== undefined && /^[A-Za-z0-9_-]{6,}$/.test(id)) {
      return `https://youtube.com/watch?v=${encodeURIComponent(id)}`;
    }
    return null;
  }
  if (segments[0] === "watch") {
    const v = getQueryParam(parsed, "v");
    if (v !== null && /^[A-Za-z0-9_-]{6,}$/.test(v)) {
      return `https://youtube.com/watch?v=${encodeURIComponent(v)}`;
    }
  }
  if (
    (segments[0] === "shorts" || segments[0] === "embed" || segments[0] === "live") &&
    segments[1] !== undefined &&
    /^[A-Za-z0-9_-]{6,}$/.test(segments[1])
  ) {
    return `https://youtube.com/watch?v=${encodeURIComponent(segments[1])}`;
  }
  return null;
};

const canonicalizeTikTok = (parsed: ParsedHttpUrl): string | null => {
  const segments = parsed.pathname.split("/").filter((s) => s.length > 0);
  // /@user/video/{id} or /@user/photo/{id}
  if (
    segments[0]?.startsWith("@") &&
    (segments[1] === "video" || segments[1] === "photo") &&
    segments[2] !== undefined &&
    /^\d+$/.test(segments[2])
  ) {
    return `https://tiktok.com/${segments[0].toLowerCase()}/${segments[1]}/${segments[2]}`;
  }
  // /v/{id}.html or /video/{id}
  if ((segments[0] === "v" || segments[0] === "video") && segments[1] !== undefined) {
    const id = segments[1].replace(/\.html$/i, "");
    if (/^\d+$/.test(id)) {
      return `https://tiktok.com/video/${id}`;
    }
  }
  return null;
};

type CanonicalizeUrl = (parsed: ParsedHttpUrl, host: string) => string | null;

const INSTAGRAM_DOMAINS = ["instagram.com", "instagr.am"];

const SOCIAL_CANONICALIZERS = new Map<string, CanonicalizeUrl>([
  ...INSTAGRAM_DOMAINS.map((domain) => [domain, canonicalizeInstagram] as const),
  ["tiktok.com", canonicalizeTikTok],
  ["youtube.com", canonicalizeYouTube],
  ["music.youtube.com", canonicalizeYouTube],
  ["youtu.be", canonicalizeYouTube],
]);

const SOCIAL_HOSTS: ReadonlySet<string> = new Set([
  ...SOCIAL_CANONICALIZERS.keys(),
  "facebook.com",
  "fb.watch",
  "pinterest.com",
  "pinterest.fr",
  "pin.it",
  "x.com",
  "twitter.com",
  "threads.net",
  "reddit.com",
]);

const isSocialDomain = (host: string): boolean => {
  for (const domain of SOCIAL_HOSTS) {
    if (matchesDomain(host, domain)) return true;
  }
  return false;
};

/**
 * Produces a deterministic canonical URL for duplicate detection and evidence identity.
 * Strips fragments, default ports, and tracking query parameters; canonicalizes Instagram,
 * YouTube, and TikTok post/video URLs while preserving meaningful paths and query parameters.
 */
export const normalizeCaptureUrl = (rawUrl: string): string | null => {
  const parsed = parseHttpUrl(rawUrl);
  if (parsed === null) return null;

  const host = parsed.hostname;
  const bareHost = stripCommonSubdomain(host);

  const canonical = SOCIAL_CANONICALIZERS.get(bareHost)?.(parsed, bareHost);
  if (canonical) return canonical;

  const portPart =
    parsed.port === "" ||
    (parsed.protocol === "https:" && parsed.port === "443") ||
    (parsed.protocol === "http:" && parsed.port === "80")
      ? ""
      : `:${parsed.port}`;

  const keptParams: Array<readonly [string, string]> = [];
  const social = isSocialDomain(host);
  for (const [key, value] of parsed.queryParams) {
    const lower = key.toLowerCase();
    if (
      lower.startsWith("utm_") ||
      TRACKING_PARAM_EXACT.has(lower) ||
      (social && SOCIAL_TRACKING_PARAMS.has(lower))
    )
      continue;
    keptParams.push([key, value]);
  }
  keptParams.sort(([aKey], [bKey]) => (aKey < bKey ? -1 : aKey > bKey ? 1 : 0));

  const search =
    keptParams.length === 0
      ? ""
      : `?${keptParams.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&")}`;

  const cleanPath =
    parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, "") : parsed.pathname;
  const pathPart = cleanPath === "/" && search === "" ? "" : cleanPath;

  return `${parsed.protocol}//${host}${portPart}${pathPart}${search}`;
};

export const isSocialHost = (rawUrl: string): boolean => {
  const parsed = parseHttpUrl(rawUrl);
  return parsed !== null && isSocialDomain(parsed.hostname);
};

export const isInstagramUrl = (rawUrl: string): boolean => {
  const parsed = parseHttpUrl(rawUrl);
  return (
    parsed !== null && INSTAGRAM_DOMAINS.some((domain) => matchesDomain(parsed.hostname, domain))
  );
};

export const detectSourceKind = (rawUrl: string): SourceKind => {
  const parsed = parseHttpUrl(rawUrl);
  if (parsed === null) return SOURCE_KINDS.OTHER;
  return isSocialDomain(parsed.hostname) ? SOURCE_KINDS.SOCIAL : SOURCE_KINDS.WEB;
};
