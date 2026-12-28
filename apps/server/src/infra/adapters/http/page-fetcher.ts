import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import { isInstagramUrl, scrubCaptureText } from "@forkcast/core/capture";
import { ERROR_CODES } from "@forkcast/core/contracts";
import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import { AppError } from "../../../kit/errors/app-error";
import type { FetchedPage, PageFetchPort } from "./port";
import { type DnsLookupFn, type LookupAddress, resolveSafeTargetUrl } from "./ssrf-guard";

const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 15_000;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const USER_AGENT = "Forkcast/1.0 (+https://github.com/redboarddev/forkcast)";

export interface GuardedPageFetcherOptions {
  readonly fetchImpl?: typeof fetch;
  readonly lookupFn?: DnsLookupFn;
  readonly timeoutMs?: number;
  readonly maxBodyBytes?: number;
}

const isRedirect = (status: number): boolean =>
  status === 301 || status === 302 || status === 303 || status === 307 || status === 308;

const TEXT_TYPES = new Set([
  "",
  "text/html",
  "application/xhtml+xml",
  "text/plain",
  "application/ld+json",
]);

const decodeBody = (bytes: Uint8Array, contentType: string): string => {
  const charset = /\bcharset\s*=\s*["']?([\w.-]+)/i.exec(contentType)?.[1];
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
};

const cancelResponseBody = async (response: Response): Promise<void> => {
  try {
    await response.body?.cancel();
  } catch {
    // Best-effort cancellation on discarded responses.
  }
};

const readCappedBody = async (response: Response, maxBytes: number): Promise<string> => {
  const reader = response.body?.getReader();
  if (reader === undefined) return "";

  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value === undefined) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      const overflow = total - maxBytes;
      chunks.push(value.subarray(0, value.byteLength - overflow));
      await reader.cancel();
      break;
    }
    chunks.push(value);
  }

  return decodeBody(Buffer.concat(chunks), response.headers.get("content-type") ?? "");
};

interface RawHttpResult {
  readonly status: number;
  readonly location: string | null;
  readonly contentType: string;
  readonly readBody: (maxBytes: number) => Promise<string>;
  readonly cancel: () => Promise<void>;
}

/**
 * Connects directly to the already-validated public IP(s) via custom `lookup`, preserving the
 * original `Host` header and TLS SNI `servername` so DNS rebinding cannot bypass the SSRF guard.
 */
const requestWithPinnedAddresses = (
  targetUrl: URL,
  addresses: readonly LookupAddress[],
  signal: AbortSignal,
): Promise<RawHttpResult> =>
  new Promise((resolve, reject) => {
    const primary = addresses[0];
    if (primary === undefined) {
      reject(
        new AppError({
          code: ERROR_CODES.UNSUPPORTED_SOURCE,
          status: 422,
          message: "No resolved target address available",
        }),
      );
      return;
    }

    const pinnedLookup: LookupFunction = (_hostname, lookupOpts, callback) => {
      if (typeof lookupOpts === "object" && lookupOpts !== null && lookupOpts.all) {
        callback(
          null,
          addresses.map((entry) => ({
            address: entry.address,
            family: entry.family === 6 ? 6 : 4,
          })),
        );
        return;
      }
      callback(null, primary.address, primary.family === 6 ? 6 : 4);
    };

    const isHttps = targetUrl.protocol === "https:";
    const hostname = targetUrl.hostname.replace(/^\[|\]$/g, "");
    const port = targetUrl.port !== "" ? Number(targetUrl.port) : isHttps ? 443 : 80;
    const path = `${targetUrl.pathname}${targetUrl.search}`;

    const commonOpts = {
      hostname,
      port,
      path,
      method: "GET",
      signal,
      lookup: pinnedLookup,
      headers: {
        Host: targetUrl.host,
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "fr,en;q=0.8",
      },
    };

    const req = isHttps
      ? https.request({ ...commonOpts, servername: hostname })
      : http.request(commonOpts);

    req.once("error", reject);
    req.once("response", (res) => {
      const status = res.statusCode ?? 0;
      const rawLocation = res.headers.location;
      const location =
        typeof rawLocation === "string"
          ? rawLocation
          : Array.isArray(rawLocation)
            ? (rawLocation[0] ?? null)
            : null;
      const rawContentType = res.headers["content-type"];
      const contentType = (
        typeof rawContentType === "string" ? rawContentType : (rawContentType?.[0] ?? "")
      ).toLowerCase();

      const cancel = async (): Promise<void> => {
        res.destroy();
      };

      const readBody = (maxBytes: number): Promise<string> =>
        new Promise((resolveBody, rejectBody) => {
          const chunks: Buffer[] = [];
          let total = 0;
          let settled = false;

          const finish = (): void => {
            if (settled) return;
            settled = true;
            resolveBody(decodeBody(Buffer.concat(chunks), contentType));
          };

          res.on("data", (chunk: Buffer) => {
            if (settled) return;
            total += chunk.byteLength;
            if (total > maxBytes) {
              const overflow = total - maxBytes;
              chunks.push(chunk.subarray(0, chunk.byteLength - overflow));
              res.destroy();
              finish();
              return;
            }
            chunks.push(chunk);
          });
          res.once("end", finish);
          res.once("close", () => {
            if (!settled) rejectBody(new Error("Recipe page response closed before completion"));
          });
          res.once("error", (err) => {
            if (settled) return;
            settled = true;
            rejectBody(err);
          });
        });

      resolve({ status, location, contentType, readBody, cancel });
    });

    req.end();
  });

const requestViaFetchImpl = async (
  fetchImpl: typeof fetch,
  targetUrl: URL,
  signal: AbortSignal,
): Promise<RawHttpResult> => {
  const response = await fetchImpl(targetUrl.toString(), {
    method: "GET",
    redirect: "manual",
    credentials: "omit",
    signal,
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "fr,en;q=0.8",
    },
  });
  return {
    status: response.status,
    location: response.headers.get("location"),
    contentType: response.headers.get("content-type")?.toLowerCase() ?? "",
    readBody: (maxBytes) => readCappedBody(response, maxBytes),
    cancel: () => cancelResponseBody(response),
  };
};

type ParsedDocument = ReturnType<typeof parseHTML>["document"];

const getMetaContent = (
  doc: ParsedDocument,
  selectors: readonly string[],
  maxLength = 2000,
): string | null => {
  for (const selector of selectors) {
    const el = doc.querySelector(selector);
    const content = el?.getAttribute("content")?.trim();
    if (content !== undefined && content !== "") return scrubCaptureText(content, maxLength);
  }
  return null;
};

const extractFromHtml = (html: string, finalUrl: string, statusCode: number): FetchedPage => {
  const { document } = parseHTML(html);

  const jsonLd: string[] = [];
  const scripts = document.querySelectorAll('script[type*="ld+json" i]');
  for (const script of scripts) {
    if (jsonLd.length >= 20) break;
    const raw = script.textContent?.trim();
    if (raw !== undefined && raw !== "" && raw.length <= 200_000) {
      jsonLd.push(raw);
    }
  }

  const title =
    getMetaContent(document, ['meta[property="og:title"]', 'meta[name="twitter:title"]']) ??
    (document.querySelector("title")?.textContent
      ? scrubCaptureText(document.querySelector("title")?.textContent ?? "", 500)
      : null);

  const description = getMetaContent(
    document,
    [
      'meta[property="og:description"]',
      'meta[name="description"]',
      'meta[name="twitter:description"]',
    ],
    8000,
  );

  const author = getMetaContent(document, [
    'meta[name="author"]',
    'meta[property="article:author"]',
  ]);

  const canonicalHref = document.querySelector('link[rel="canonical"]')?.getAttribute("href");
  let canonicalUrl: string | null = null;
  if (canonicalHref !== null && canonicalHref !== undefined && canonicalHref.trim() !== "") {
    try {
      const resolved = new URL(canonicalHref.trim(), finalUrl);
      if (
        (resolved.protocol === "http:" || resolved.protocol === "https:") &&
        resolved.username === "" &&
        resolved.password === ""
      ) {
        canonicalUrl = resolved.toString();
      }
    } catch {
      canonicalUrl = null;
    }
  }

  for (const el of document.querySelectorAll(
    "script, style, noscript, template, nav, form, footer, [hidden]",
  )) {
    el.remove();
  }
  // Readability mutates the DOM. Keep a fallback before handing over the only copy.
  const bodyText = document.querySelector("body")?.innerHTML ?? document.toString();
  let mainText: string | null = null;
  try {
    const article = new Readability(document).parse();
    // textContent joins adjacent list items without separators, losing ingredient boundaries.
    const text = article?.content ?? article?.textContent ?? "";
    const scrubbed = scrubCaptureText(text, 40_000);
    if (scrubbed !== "") mainText = scrubbed;
  } catch {
    mainText = null;
  }

  if (mainText === null) {
    const scrubbed = scrubCaptureText(bodyText, 40_000);
    if (scrubbed !== "") mainText = scrubbed;
  }

  return {
    finalUrl,
    statusCode,
    title: title === "" ? null : title,
    description: description === "" ? null : description,
    canonicalUrl,
    author: author === "" ? null : author,
    jsonLd,
    mainText,
  };
};

const resolveWithinDeadline = async (url: string, signal: AbortSignal, lookupFn?: DnsLookupFn) => {
  signal.throwIfAborted();
  const parsed = URL.parse(url);
  if (parsed !== null && isInstagramUrl(parsed.href)) {
    throw new AppError({
      code: ERROR_CODES.UNSUPPORTED_SOURCE,
      status: 422,
      message: "Instagram pages require a shared caption or recording",
    });
  }
  // Node's DNS lookup cannot be cancelled. Stop waiting for it at the same deadline as the HTTP request.
  return new Promise<Awaited<ReturnType<typeof resolveSafeTargetUrl>>>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    resolveSafeTargetUrl(url, lookupFn)
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", onAbort));
  });
};

export const createGuardedPageFetcher = (
  options: GuardedPageFetcherOptions = {},
): PageFetchPort => {
  const fetchImpl = options.fetchImpl;
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
  const maxBodyBytes = options.maxBodyBytes ?? MAX_BODY_BYTES;

  return {
    async fetchPage(rawUrl, callOptions): Promise<FetchedPage> {
      const timeoutSignal = AbortSignal.timeout(timeoutMs);
      const signal =
        callOptions?.signal !== undefined
          ? AbortSignal.any([callOptions.signal, timeoutSignal])
          : timeoutSignal;

      let nextUrl = rawUrl;
      for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
        const currentTarget = await resolveWithinDeadline(nextUrl, signal, options.lookupFn);
        const res =
          fetchImpl !== undefined
            ? await requestViaFetchImpl(fetchImpl, currentTarget.url, signal)
            : await requestWithPinnedAddresses(currentTarget.url, currentTarget.addresses, signal);

        if (isRedirect(res.status)) {
          await res.cancel();
          if (res.location === null || redirects >= MAX_REDIRECTS) {
            throw new AppError({
              code: ERROR_CODES.UNSUPPORTED_SOURCE,
              status: 422,
              message: "Too many redirects while fetching recipe page",
            });
          }
          try {
            nextUrl = new URL(res.location, currentTarget.url).toString();
          } catch {
            throw new AppError({
              code: ERROR_CODES.UNSUPPORTED_SOURCE,
              status: 422,
              message: "Invalid recipe page redirect",
            });
          }
          continue;
        }

        if (res.status < 200 || res.status >= 300) {
          await res.cancel();
          const retryable = res.status === 408 || res.status === 429 || res.status >= 500;
          throw new AppError({
            code: ERROR_CODES.UNSUPPORTED_SOURCE,
            status: 422,
            details: { retryable },
            message: `Remote page returned HTTP ${res.status}`,
          });
        }

        const mediaType = res.contentType.split(";", 1)[0]?.trim() ?? "";
        if (!TEXT_TYPES.has(mediaType)) {
          await res.cancel();
          throw new AppError({
            code: ERROR_CODES.UNSUPPORTED_SOURCE,
            status: 422,
            message: `Unsupported page content type: ${res.contentType}`,
          });
        }

        const body = await res.readBody(maxBodyBytes);
        const finalUrl = currentTarget.url.toString();
        if (mediaType === "text/plain" || mediaType === "application/ld+json") {
          return {
            finalUrl,
            statusCode: res.status,
            title: null,
            description: null,
            canonicalUrl: null,
            author: null,
            jsonLd: mediaType === "application/ld+json" && body.length <= 500_000 ? [body] : [],
            mainText: mediaType === "text/plain" ? scrubCaptureText(body, 40_000) || null : null,
          };
        }
        return extractFromHtml(body, finalUrl, res.status);
      }

      throw new AppError({
        code: ERROR_CODES.UNSUPPORTED_SOURCE,
        status: 422,
        message: "Redirect limit exceeded",
      });
    },
  };
};
