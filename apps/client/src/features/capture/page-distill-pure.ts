import type { CaptureMetaInput } from "@forkcast/core/contracts";

type CaptureMetaPage = NonNullable<CaptureMetaInput["page"]>;

const MAX_CAPTURE_META_BYTES = 240 * 1024;
const SUBSTANTIAL_DESCRIPTION_MIN_CHARS = 120;

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

const utf8ByteLength = (text: string): number => {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(text).length;
  }
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
};

const parseIpv4Octets = (host: string): readonly [number, number, number, number] | null => {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const value = Number.parseInt(part, 10);
    if (!Number.isInteger(value) || value < 0 || value > 255) return null;
    nums.push(value);
  }
  const [a, b, c, d] = nums;
  if (a === undefined || b === undefined || c === undefined || d === undefined) return null;
  return [a, b, c, d];
};

const isPrivateOrReservedIpv4 = (octets: readonly [number, number, number, number]): boolean => {
  const [a, b] = octets;
  if (a === 0) return true;
  if (a === 10) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
};

const isPrivateOrReservedIpv6 = (rawHost: string): boolean => {
  const lower = rawHost.toLowerCase();
  if (
    lower === "::" ||
    lower === "::1" ||
    lower === "0:0:0:0:0:0:0:1" ||
    lower === "0:0:0:0:0:0:0:0"
  ) {
    return true;
  }
  if (lower.startsWith("::ffff:")) {
    const mapped = lower.slice("::ffff:".length);
    const ipv4 = parseIpv4Octets(mapped);
    if (ipv4 !== null) return isPrivateOrReservedIpv4(ipv4);
    const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(mapped);
    if (hexMatch?.[1] !== undefined && hexMatch[2] !== undefined) {
      const hi = Number.parseInt(hexMatch[1], 16);
      const lo = Number.parseInt(hexMatch[2], 16);
      return isPrivateOrReservedIpv4([(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff]);
    }
    return true;
  }
  if (lower.startsWith("64:ff9b:")) return true;
  const firstSegment = lower.split(":")[0] ?? "";
  if (firstSegment === "") return true;
  const firstWord = Number.parseInt(firstSegment, 16);
  if (!Number.isFinite(firstWord)) return true;
  if (firstWord < 0x2000 || firstWord > 0x3fff) return true;
  if (lower.startsWith("2001:db8:") || lower.startsWith("2001:0db8:")) return true;
  return false;
};

/**
 * Validates that a URL is a credential-free public HTTP(S) target before any on-device fetch.
 * Rejects loopback, RFC1918/link-local/CGNAT IPs, local mDNS/internal hostnames, and userinfo.
 */
export const isSafePublicHttpUrl = (rawUrl: string): boolean => {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
  if (parsed.username !== "" || parsed.password !== "") return false;

  const rawHost = parsed.hostname.trim().toLowerCase().replace(/\.+$/, "");
  if (rawHost === "") return false;

  const host = rawHost.startsWith("[") && rawHost.endsWith("]") ? rawHost.slice(1, -1) : rawHost;
  if (host === "") return false;

  if (host.includes(":")) {
    return !isPrivateOrReservedIpv6(host);
  }

  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa") ||
    host.endsWith(".lan")
  ) {
    return false;
  }

  if (!host.includes(".")) return false;
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) return false;

  const ipv4 = parseIpv4Octets(host);
  if (ipv4 !== null) {
    return !isPrivateOrReservedIpv4(ipv4);
  }

  const labels = host.split(".");
  if (labels.every((label) => /^(0x[0-9a-f]+|\d+)$/i.test(label))) {
    return false;
  }

  return true;
};

const isRecipeTypeValue = (value: unknown): boolean => {
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return (
      normalized === "recipe" ||
      normalized === "https://schema.org/recipe" ||
      normalized === "http://schema.org/recipe" ||
      normalized.endsWith(":recipe")
    );
  }
  if (Array.isArray(value)) {
    return value.some((item) => isRecipeTypeValue(item));
  }
  return false;
};

const containsRecipeNode = (node: unknown, depth = 0): boolean => {
  if (depth > 8 || node === null || typeof node !== "object") return false;
  if (Array.isArray(node)) {
    return node.some((item) => containsRecipeNode(item, depth + 1));
  }
  const record = node as Record<string, unknown>;
  if (isRecipeTypeValue(record["@type"])) return true;
  if (Array.isArray(record["@graph"])) {
    if (containsRecipeNode(record["@graph"], depth + 1)) return true;
  }
  if (record.mainEntity !== undefined && containsRecipeNode(record.mainEntity, depth + 1)) {
    return true;
  }
  return false;
};

const isRecipeJsonLdBlock = (rawBlock: string): boolean => {
  try {
    const parsed: unknown = JSON.parse(rawBlock);
    return containsRecipeNode(parsed);
  } catch {
    return false;
  }
};

export const hasRecipeJsonLd = (jsonLd: readonly string[] | undefined): boolean => {
  if (jsonLd === undefined || jsonLd.length === 0) return false;
  return jsonLd.some((block) => isRecipeJsonLdBlock(block));
};

/**
 * Only skip phone-side distillation when the snapshot already has a real Recipe JSON-LD node
 * OR a substantial description (>= 120 chars). An unrelated BreadcrumbList JSON-LD or bare title
 * must NOT suppress distillation.
 */
export const shouldDistillPageMeta = (page: CaptureMetaInput["page"] | undefined): boolean => {
  if (page === undefined) return true;
  if (hasRecipeJsonLd(page.jsonLd)) return false;
  if (
    typeof page.description === "string" &&
    page.description.trim().length >= SUBSTANTIAL_DESCRIPTION_MIN_CHARS
  ) {
    return false;
  }
  return true;
};

const trimStringToFitBytes = (
  value: string,
  budgetBytes: number,
  measure: (candidate: string) => number,
): string => {
  if (budgetBytes <= 0 || value === "") return "";
  if (measure(value) <= budgetBytes) return value;
  let low = 0;
  let high = value.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (measure(value.slice(0, mid)) <= budgetBytes) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  let end = low;
  if (end > 0) {
    const code = value.charCodeAt(end - 1);
    if (code >= 0xd800 && code <= 0xdbff) {
      end -= 1;
    }
  }
  return value.slice(0, end);
};

/**
 * Budgets the serialized UTF-8 JSON size of `meta` within `maxBytes` (default 240 KiB),
 * preserving user text/note first, then page description, then complete Recipe JSON-LD blocks.
 * Never slices a JSON-LD block mid-object.
 */
export const budgetCaptureMeta = (
  meta: CaptureMetaInput,
  maxBytes: number = MAX_CAPTURE_META_BYTES,
): CaptureMetaInput => {
  const sizeOf = (candidate: CaptureMetaInput): number => utf8ByteLength(JSON.stringify(candidate));

  if (sizeOf(meta) <= maxBytes) return meta;

  let current: CaptureMetaInput = {
    ...meta,
    ...(meta.page !== undefined
      ? {
          page: {
            ...meta.page,
            ...(meta.page.jsonLd !== undefined ? { jsonLd: [...meta.page.jsonLd] } : {}),
          },
        }
      : {}),
  };

  if (current.page?.jsonLd !== undefined && current.page.jsonLd.length > 0) {
    const recipeOnly = current.page.jsonLd.filter((block) => isRecipeJsonLdBlock(block));
    const ordered = recipeOnly.length > 0 ? recipeOnly : current.page.jsonLd;

    const { jsonLd: _droppedLd, ...baseWithoutJsonLd } = current.page;
    const kept: string[] = [];

    for (const block of ordered) {
      const trial: CaptureMetaInput = {
        ...current,
        page: {
          ...baseWithoutJsonLd,
          jsonLd: [...kept, block],
        },
      };
      if (sizeOf(trial) <= maxBytes) {
        kept.push(block);
      }
    }

    current = {
      ...current,
      page: kept.length > 0 ? { ...baseWithoutJsonLd, jsonLd: kept } : baseWithoutJsonLd,
    };
    if (sizeOf(current) <= maxBytes) return current;
  }

  if (current.page?.mainText !== undefined && sizeOf(current) > maxBytes) {
    const { mainText: originalMain, ...pageWithoutMain } = current.page;
    const trimmedMain = trimStringToFitBytes(originalMain, maxBytes, (candidate) =>
      sizeOf({
        ...current,
        page: candidate === "" ? pageWithoutMain : { ...pageWithoutMain, mainText: candidate },
      }),
    );
    current = {
      ...current,
      page: trimmedMain === "" ? pageWithoutMain : { ...pageWithoutMain, mainText: trimmedMain },
    };
    if (sizeOf(current) <= maxBytes) return current;
  }

  if (current.page?.description !== undefined && sizeOf(current) > maxBytes) {
    const { description: originalDesc, ...pageWithoutDesc } = current.page;
    const trimmedDesc = trimStringToFitBytes(originalDesc, maxBytes, (candidate) =>
      sizeOf({
        ...current,
        page: candidate === "" ? pageWithoutDesc : { ...pageWithoutDesc, description: candidate },
      }),
    );
    current = {
      ...current,
      page: trimmedDesc === "" ? pageWithoutDesc : { ...pageWithoutDesc, description: trimmedDesc },
    };
    if (sizeOf(current) <= maxBytes) return current;
  }

  if (current.page !== undefined && Object.keys(current.page).length === 0) {
    const { page: _dropped, ...rest } = current;
    current = rest;
    if (sizeOf(current) <= maxBytes) return current;
  }

  if (current.text !== undefined && sizeOf(current) > maxBytes) {
    const { text: originalText, ...rest } = current;
    const trimmedText = trimStringToFitBytes(originalText, maxBytes, (candidate) =>
      sizeOf(candidate === "" ? rest : { ...rest, text: candidate }),
    );
    current = trimmedText === "" ? rest : { ...rest, text: trimmedText };
    if (sizeOf(current) <= maxBytes) return current;
  }

  if (current.note !== undefined && sizeOf(current) > maxBytes) {
    const { note: originalNote, ...rest } = current;
    const trimmedNote = trimStringToFitBytes(originalNote, maxBytes, (candidate) =>
      sizeOf(candidate === "" ? rest : { ...rest, note: candidate }),
    );
    current = trimmedNote === "" ? rest : { ...rest, note: trimmedNote };
  }

  return current;
};

export const decodeHtmlEntities = (input: string): string =>
  input.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, entity: string) => {
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : full;
    }
    if (entity.startsWith("#")) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : full;
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? full;
  });

const getAttr = (tag: string, attrName: string): string | null => {
  const target = attrName.toLowerCase();
  const attrRe =
    /\s([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match = attrRe.exec(tag);
  while (match !== null) {
    if (match[1]?.toLowerCase() === target) {
      const raw = match[2] ?? match[3] ?? match[4];
      return raw !== undefined ? decodeHtmlEntities(raw).trim() : null;
    }
    match = attrRe.exec(tag);
  }
  return null;
};

const extractMetaMap = (html: string): Map<string, string> => {
  const map = new Map<string, string>();
  const metaRe = /<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
  let match = metaRe.exec(html);
  while (match !== null) {
    const tag = match[0];
    const key = (getAttr(tag, "property") ?? getAttr(tag, "name") ?? "").toLowerCase();
    const content = getAttr(tag, "content");
    if (key !== "" && content !== null && content !== "" && !map.has(key)) {
      map.set(key, content);
    }
    match = metaRe.exec(html);
  }
  return map;
};

const extractCanonicalHref = (html: string, baseUrl: string): string | undefined => {
  const linkRe = /<link\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
  let match = linkRe.exec(html);
  while (match !== null) {
    const tag = match[0];
    const rel = getAttr(tag, "rel")?.toLowerCase() ?? "";
    if (rel.split(/\s+/).includes("canonical")) {
      const href = getAttr(tag, "href");
      if (href !== null && href !== "") {
        try {
          const resolved = new URL(href, baseUrl);
          if (isSafePublicHttpUrl(resolved.toString())) {
            return resolved.toString().slice(0, 2048);
          }
        } catch {
          return undefined;
        }
      }
    }
    match = linkRe.exec(html);
  }
  return undefined;
};

const extractJsonLdBlocks = (html: string): string[] => {
  const blocks: string[] = [];
  const scriptRe =
    /<script\b[^>]*\btype\s*=\s*["']application\/ld\+json(?:;[^"']*)?["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match = scriptRe.exec(html);
  while (match !== null && blocks.length < 20) {
    const raw = match[1]?.trim() ?? "";
    if (raw !== "" && raw.length <= 100_000) {
      blocks.push(raw);
    }
    match = scriptRe.exec(html);
  }
  return blocks;
};

/**
 * Pure HTML distiller extracting only recipe-relevant metadata (OG title/description, author,
 * canonical URL, JSON-LD blocks). Raw HTML is immediately discarded.
 */
export const distillHtmlToPageMeta = (html: string, baseUrl: string): CaptureMetaPage | null => {
  const metas = extractMetaMap(html);

  const titleTagMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const titleTag =
    titleTagMatch?.[1] !== undefined ? decodeHtmlEntities(titleTagMatch[1]).trim() : "";

  const title = metas.get("og:title") ?? metas.get("twitter:title") ?? (titleTag || undefined);
  const description =
    metas.get("og:description") ?? metas.get("description") ?? metas.get("twitter:description");
  const author = metas.get("author") ?? metas.get("article:author");
  const canonicalUrl = extractCanonicalHref(html, baseUrl);
  const jsonLd = extractJsonLdBlocks(html);

  const hasUsefulContent =
    (title !== undefined && title !== "") ||
    (description !== undefined && description !== "") ||
    jsonLd.length > 0;
  if (!hasUsefulContent) return null;

  return {
    ...(title !== undefined && title !== "" ? { title: title.slice(0, 500) } : {}),
    ...(description !== undefined && description !== ""
      ? { description: description.slice(0, 8000) }
      : {}),
    ...(canonicalUrl !== undefined ? { canonicalUrl } : {}),
    ...(author !== undefined && author !== "" ? { author: author.slice(0, 300) } : {}),
    ...(jsonLd.length > 0 ? { jsonLd } : {}),
  };
};
