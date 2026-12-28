import {
  CAPTURE_INPUT_KINDS,
  type CaptureInputKind,
  type CaptureMetaInput,
  httpUrlSchema,
} from "@forkcast/core/contracts";
import type { ShareIntent } from "expo-share-intent";
import type { EnqueueFileInput } from "./outbox-logic";

export interface ParsedSharePayload {
  readonly handoffId: string;
  readonly meta: CaptureMetaInput;
  readonly files: readonly EnqueueFileInput[];
}

export interface ParseShareOptions {
  readonly deliveryNonce?: string;
  readonly nowMs?: number;
}

const HTTP_URL_RE = /https?:\/\/[^\s<>"«»“”]+/i;
const TRAILING_SENTENCE_PUNCT_RE = /[.,;!?]+$/;
const DELIVERY_WINDOW_MS = 5_000;

const stripTrailingUrlPunctuation = (raw: string): string => {
  let result = raw.replace(TRAILING_SENTENCE_PUNCT_RE, "");
  while (result.endsWith(")")) {
    const opens = (result.match(/\(/g) ?? []).length;
    const closes = (result.match(/\)/g) ?? []).length;
    if (closes > opens) {
      result = result.slice(0, -1).replace(TRAILING_SENTENCE_PUNCT_RE, "");
    } else {
      break;
    }
  }
  return result.replace(TRAILING_SENTENCE_PUNCT_RE, "");
};

export const extractHttpUrl = (value: string | null | undefined): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed === "") return null;
  const match = HTTP_URL_RE.exec(trimmed);
  const candidate = match !== null ? stripTrailingUrlPunctuation(match[0]) : trimmed;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (parsed.username !== "" || parsed.password !== "") return null;
    return parsed.toString();
  } catch {
    return null;
  }
};

export const captureAddress = (raw: string): string | null => {
  if (!HTTP_URL_RE.test(raw)) return null;
  const url = extractHttpUrl(raw);
  return httpUrlSchema.safeParse(url).success ? url : null;
};

const normalizeUrlForComparison = (value: string | null | undefined): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed === "") return null;
  try {
    const parsed = new URL(stripTrailingUrlPunctuation(trimmed));
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
};

const isBareDuplicateUrlText = (
  rawText: string,
  extractedUrl: string | null,
  webUrl: string | null | undefined,
): boolean => {
  if (rawText === "") return true;
  if (rawText === extractedUrl || rawText === webUrl) return true;
  if (/\s/.test(rawText)) return false;
  const normalizedText = normalizeUrlForComparison(rawText);
  if (normalizedText === null) return false;
  if (extractedUrl !== null && normalizedText === normalizeUrlForComparison(extractedUrl)) {
    return true;
  }
  if (
    webUrl !== null &&
    webUrl !== undefined &&
    normalizedText === normalizeUrlForComparison(webUrl)
  ) {
    return true;
  }
  return false;
};

export const parseSafariJsonLd = (raw: string | undefined): readonly string[] => {
  if (typeof raw !== "string") return [];
  const trimmed = raw.trim();
  if (trimmed === "") return [];
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      return parsed
        .map((item) => (typeof item === "object" && item !== null ? JSON.stringify(item) : item))
        .filter((item): item is string => typeof item === "string" && item.trim() !== "")
        .slice(0, 20)
        .map((item) => item.trim().slice(0, 100_000));
    }
    if (typeof parsed === "object" && parsed !== null) {
      return [JSON.stringify(parsed).slice(0, 100_000)];
    }
  } catch {
    // Legacy Safari preprocessor joined multiple JSON-LD blocks with newlines.
    const lines = trimmed
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== "");
    if (lines.length > 1) {
      const validJsonLines = lines
        .filter((line) => {
          try {
            const parsed: unknown = JSON.parse(line);
            return typeof parsed === "object" && parsed !== null;
          } catch {
            return false;
          }
        })
        .slice(0, 20)
        .map((line) => line.slice(0, 100_000));
      if (validJsonLines.length > 0) return validJsonLines;
    }
  }
  return [trimmed.slice(0, 100_000)];
};

const inferMimeType = (filename: string, rawMime: string | null | undefined): string => {
  const cleaned = rawMime?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (cleaned !== "" && cleaned !== "application/octet-stream") return cleaned;
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  switch (ext) {
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    case "heic":
      return "image/heic";
    case "heif":
      return "image/heif";
    case "mp4":
    case "m4v":
      return "video/mp4";
    case "mov":
      return "video/quicktime";
    case "webm":
      return "video/webm";
    case "m4a":
      return "audio/mp4";
    case "mp3":
      return "audio/mpeg";
    case "wav":
      return "audio/wav";
    case "ogg":
      return "audio/ogg";
    case "flac":
      return "audio/flac";
    case "aac":
      return "audio/aac";
    default:
      return cleaned || "application/octet-stream";
  }
};

const roleFromMime = (mimeType: string): string => {
  if (mimeType.startsWith("video/")) return "video";
  if (mimeType.startsWith("audio/")) return "audio";
  if (mimeType.startsWith("image/")) return "image";
  return "file";
};

const basenameOf = (path: string, index: number): string => {
  const cleanPath = path.split("?")[0] ?? path;
  const part = cleanPath.split(/[\\/]/).pop();
  return part && part.trim() !== "" ? part.slice(0, 255) : `shared-${index + 1}`;
};

/** Stable FNV-1a 64-bit hex fingerprint (no crypto dependency needed). */
const fingerprint = (input: string): string => {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5 ^ 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x01000193);
  }
  return `share-${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
};

const detectInputKind = (
  files: readonly EnqueueFileInput[],
  url: string | null,
  text: string,
): CaptureInputKind | null => {
  if (files.length > 0) {
    if (files.some((f) => f.mimeType.startsWith("video/"))) return CAPTURE_INPUT_KINDS.VIDEO;
    if (files.some((f) => f.mimeType.startsWith("audio/"))) return CAPTURE_INPUT_KINDS.AUDIO;
    return CAPTURE_INPUT_KINDS.IMAGE;
  }
  if (url !== null) return CAPTURE_INPUT_KINDS.URL;
  if (text !== "") return CAPTURE_INPUT_KINDS.TEXT;
  return null;
};

const readMetaString = (
  metaRecord: Record<string, string | undefined> | undefined,
  keys: readonly string[],
): string => {
  if (metaRecord === undefined) return "";
  for (const key of keys) {
    const value = metaRecord[key];
    if (typeof value === "string" && value.trim() !== "") {
      return value.trim();
    }
  }
  return "";
};

export interface ParsedInlineShareUrl {
  readonly nonce: string;
  readonly intent: ShareIntent;
}

const parseInlineMetaObject = (
  raw: string | null,
): Record<string, string | undefined> | undefined => {
  if (raw === null) return undefined;
  const trimmed = raw.trim();
  if (trimmed === "") return undefined;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return undefined;
    const out: Record<string, string | undefined> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "string") {
        out[key] = value;
      }
    }
    return Object.keys(out).length > 0 ? out : undefined;
  } catch {
    return undefined;
  }
};

/**
 * Parses inline share deep links (`forkcast://inline-share?type=weburl&url=...`) emitted by the
 * iOS Share Extension when no entitled App Group container is available (e.g. free Personal Team).
 */
export const parseInlineShareUrl = (
  rawUrl: string | null | undefined,
): ParsedInlineShareUrl | null => {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed.toLowerCase().startsWith("forkcast://")) return null;
  let parsed: URL;
  try {
    // URLComponents emits literal plus signs, which URLSearchParams would decode as spaces.
    parsed = new URL(trimmed.replaceAll("+", "%2B"));
  } catch {
    return null;
  }
  if (parsed.protocol !== "forkcast:" || parsed.host.toLowerCase() !== "inline-share") {
    return null;
  }

  const shareType = parsed.searchParams.get("type");
  const rawNonce = parsed.searchParams.get("nonce")?.trim() ?? "";
  const nonce = rawNonce !== "" ? rawNonce : fingerprint(trimmed);

  if (shareType === "weburl") {
    const sharedUrl = extractHttpUrl(parsed.searchParams.get("url"));
    if (sharedUrl === null) return null;
    const meta = parseInlineMetaObject(parsed.searchParams.get("meta"));
    return {
      nonce,
      intent: {
        type: "weburl",
        webUrl: sharedUrl,
        text: sharedUrl,
        files: null,
        ...(meta !== undefined ? { meta } : {}),
      },
    };
  }

  if (shareType === "text") {
    const text = (parsed.searchParams.get("text") ?? "").trim();
    if (text === "") return null;
    const embeddedUrl = extractHttpUrl(text);
    return {
      nonce,
      intent: {
        type: embeddedUrl !== null ? "weburl" : "text",
        webUrl: embeddedUrl,
        text,
        files: null,
      },
    };
  }

  return null;
};

export const parseSharePayload = (
  shareIntent: ShareIntent,
  options: ParseShareOptions = {},
): ParsedSharePayload | null => {
  const metaRecord = shareIntent.meta as Record<string, string | undefined> | undefined;
  const url =
    extractHttpUrl(metaRecord?.__url) ??
    extractHttpUrl(shareIntent.webUrl) ??
    extractHttpUrl(shareIntent.text);

  const rawText = (shareIntent.text ?? "").trim();
  const selection = readMetaString(metaRecord, ["__selection"]);
  const pageTitle = readMetaString(metaRecord, ["__title", "title", "og:title", "twitter:title"]);
  const pageDescription = readMetaString(metaRecord, [
    "__description",
    "og:description",
    "description",
    "twitter:description",
  ]);
  const pageAuthor = readMetaString(metaRecord, ["__author", "author", "article:author"]);
  const jsonLd = parseSafariJsonLd(metaRecord?.__jsonld);

  // Preserve exact attachment order delivered by the share extension.
  const files: EnqueueFileInput[] = (shareIntent.files ?? [])
    .filter((file) => typeof file.path === "string" && file.path.trim() !== "")
    .slice(0, 20)
    .map((file, index) => {
      const filename = file.fileName?.trim() || basenameOf(file.path, index);
      const mimeType = inferMimeType(filename, file.mimeType);
      return {
        uri: file.path,
        mimeType,
        filename,
        role: roleFromMime(mimeType),
      };
    });

  // Avoid duplicating the URL itself as free text when iOS passes webUrl in both fields
  // (including root URLs like https://example.com vs https://example.com/).
  const nonUrlText = isBareDuplicateUrlText(rawText, url, shareIntent.webUrl) ? "" : rawText;
  const combinedText = [nonUrlText, selection].filter((s) => s !== "").join("\n\n");

  const inputKind = detectInputKind(files, url, combinedText);
  if (inputKind === null) return null;

  // Only populate `page` when we actually have page content; a canonical URL alone would
  // create an empty PAGE_META row and prevent server acquisition.
  const hasPageData =
    pageTitle !== "" ||
    pageDescription !== "" ||
    pageAuthor !== "" ||
    jsonLd.length > 0 ||
    selection !== "";

  const page = hasPageData
    ? {
        ...(pageTitle !== "" ? { title: pageTitle.slice(0, 500) } : {}),
        ...(pageDescription !== "" ? { description: pageDescription.slice(0, 8000) } : {}),
        ...(pageAuthor !== "" ? { author: pageAuthor.slice(0, 300) } : {}),
        ...(url !== null ? { canonicalUrl: url.slice(0, 2048) } : {}),
        ...(jsonLd.length > 0 ? { jsonLd: [...jsonLd] } : {}),
        ...(selection !== "" ? { mainText: selection.slice(0, 100_000) } : {}),
      }
    : undefined;

  const meta: CaptureMetaInput = {
    v: 1,
    inputKind,
    intent: "extract",
    ...(url !== null ? { url: url.slice(0, 2048) } : {}),
    ...(inputKind === CAPTURE_INPUT_KINDS.TEXT
      ? { text: combinedText.slice(0, 100_000) }
      : nonUrlText !== ""
        ? { note: nonUrlText.slice(0, 10_000) }
        : {}),
    ...(page !== undefined ? { page } : {}),
    ...(files.length > 0
      ? {
          files: files.map((file, ordinal) => ({
            ordinal,
            role: file.role ?? "file",
            mimeType: file.mimeType,
            filename: file.filename,
          })),
        }
      : {}),
  };

  const deliveryToken =
    options.deliveryNonce !== undefined && options.deliveryNonce !== ""
      ? options.deliveryNonce
      : String(Math.floor((options.nowMs ?? Date.now()) / DELIVERY_WINDOW_MS));

  const handoffSeed = JSON.stringify({
    deliveryToken,
    url,
    rawText,
    selection,
    pageDescription,
    pageAuthor,
    jsonLd,
    files: files.map((f) => `${f.uri}|${f.filename}|${f.mimeType}`),
  });

  return {
    handoffId: fingerprint(handoffSeed),
    meta,
    files,
  };
};

export const nativeShareNonce = (link: string | null, nowMs: number): string => {
  if (link && /^forkcast:\/\/dataUrl=/i.test(link)) {
    try {
      const nonce = new URL(link).searchParams.get("nonce");
      if (nonce) return `group-${nonce}`;
    } catch {
      // Older extensions may send an opaque URL without a nonce.
    }
  }
  return `native-${Math.floor(nowMs / DELIVERY_WINDOW_MS)}`;
};
