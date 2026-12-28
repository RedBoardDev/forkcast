import { limitText } from "../domain/text-limit";

const DEFAULT_MAX_CHARS = 50_000;

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  frac12: "½",
  frac14: "¼",
  frac34: "¾",
  deg: "°",
  euro: "€",
  thinsp: " ",
  laquo: "«",
  raquo: "»",
  rsquo: "’",
  lsquo: "‘",
  ldquo: "“",
  rdquo: "”",
  times: "×",
  frac13: "⅓",
  frac23: "⅔",
  frac18: "⅛",
  frac38: "⅜",
  frac58: "⅝",
  frac78: "⅞",
  agrave: "à",
  acirc: "â",
  aelig: "æ",
  ccedil: "ç",
  eacute: "é",
  egrave: "è",
  ecirc: "ê",
  euml: "ë",
  icirc: "î",
  iuml: "ï",
  ocirc: "ô",
  oelig: "œ",
  ouml: "ö",
  ugrave: "ù",
  ucirc: "û",
  uuml: "ü",
};

const decodeHtmlEntities = (input: string): string =>
  input.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (full, entity: string) => {
    const lower = entity.toLowerCase();
    if (Object.hasOwn(NAMED_ENTITIES, lower)) {
      const named = NAMED_ENTITIES[lower] ?? full;
      return /^[A-Z]/.test(entity) ? named.toUpperCase() : named;
    }
    if (lower.startsWith("#x")) {
      const code = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : full;
    }
    if (lower.startsWith("#")) {
      const code = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : full;
    }
    return full;
  });

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

const QUERY_SECRET_RE =
  /([?&])(access_token|refresh_token|id_token|token|api_key|apikey|auth|sig|signature|secret|password|key)=([^&\s]+)/gi;

const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}\b/gi;

const stripControlChars = (input: string): string => {
  let out = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code === 0x09 || code === 0x0a || (code >= 0x20 && code !== 0x7f)) {
      out += input[i];
    }
  }
  return out;
};

/**
 * Removes scripts, styles, stray HTML, emails, and query/bearer secrets from capture text
 * before persisting evidence or passing text to an LLM.
 */
export const scrubCaptureText = (input: string, maxChars = DEFAULT_MAX_CHARS): string => {
  let text = decodeHtmlEntities(input.replace(/\r\n?/g, "\n"));
  // Drop script, style, noscript, svg, template blocks completely.
  text = text.replace(/<(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?<\/\1>/gi, " ");
  // Drop HTML comments.
  text = text.replace(/<!--[\s\S]*?-->/g, " ");
  // Preserve structural line breaks before stripping tags.
  text = text.replace(/<(?:br|hr)\s*\/?>/gi, "\n");
  text = text.replace(/<\/(?:p|div|li|tr|h[1-6]|section|article|blockquote)>/gi, "\n");
  text = text.replace(/<\/?[a-z][^<>]*>/gi, " ");

  // Strip control characters except tab/newline.
  text = stripControlChars(text);

  // Redact secrets & emails.
  text = text.replace(EMAIL_RE, "[redacted-email]");
  text = text.replace(QUERY_SECRET_RE, "$1$2=[redacted]");
  text = text.replace(BEARER_RE, "Bearer [redacted]");

  // Normalize horizontal spaces per line and collapse excessive blank lines.
  const lines = text.split("\n").map((line) => line.replace(/[ \t\u00A0]+/g, " ").trim());
  const normalized = lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return limitText(normalized, maxChars).trimEnd();
};

// Scrub decoded string values individually. Replacing entities in serialized JSON can
// turn &quot; into an unescaped quote and invalidate the whole recipe.
const scrubJsonValue = (value: unknown, depth: number): unknown => {
  if (depth > 24) return null;
  if (typeof value === "string") return scrubCaptureText(value);
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((child) => scrubJsonValue(child, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [
      scrubCaptureText(key),
      scrubJsonValue(child, depth + 1),
    ]),
  );
};

export const parseJsonLdBlock = (raw: string): object | null => {
  if (raw.length > 500_000) return null;
  const block = raw
    .trim()
    .replace(/^(?:<!--|<!\[CDATA\[)/i, "")
    .replace(/(?:-->|\]\]>)$/, "")
    .trim()
    .replace(/;$/, "");
  try {
    const encoded = /^(?:\[\s*)?\{\s*&(?:quot|#34|#x22);/i.test(block);
    const value: unknown = JSON.parse(encoded ? decodeHtmlEntities(block) : block);
    if (value === null || typeof value !== "object") return null;
    return value;
  } catch {
    return null;
  }
};

export const scrubJsonLdBlock = (raw: string): string | null => {
  const block = parseJsonLdBlock(raw);
  return block === null ? null : JSON.stringify(scrubJsonValue(block, 0));
};
