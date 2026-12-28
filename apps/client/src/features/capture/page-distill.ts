import type { CaptureMetaInput } from "@forkcast/core/contracts";
import { distillHtmlToPageMeta, isSafePublicHttpUrl } from "./page-distill-pure";

export { budgetCaptureMeta, shouldDistillPageMeta } from "./page-distill-pure";

type CaptureMetaPage = NonNullable<CaptureMetaInput["page"]>;

const MOBILE_SAFARI_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const FETCH_TIMEOUT_MS = 10_000;
const MAX_HTML_CHARS = 1_500_000;
const MAX_HTML_BYTES = 1_500_000;

const readCappedResponseText = async (response: Response): Promise<string> => {
  const reader = response.body?.getReader();
  if (reader === undefined) {
    return (await response.text()).slice(0, MAX_HTML_CHARS);
  }

  const decoder = new TextDecoder("utf-8", { fatal: false });
  let totalBytes = 0;
  const parts: string[] = [];
  try {
    while (totalBytes < MAX_HTML_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value === undefined) continue;
      const remaining = MAX_HTML_BYTES - totalBytes;
      const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value;
      totalBytes += slice.byteLength;
      parts.push(decoder.decode(slice, { stream: totalBytes < MAX_HTML_BYTES }));
      if (totalBytes >= MAX_HTML_BYTES) {
        await reader.cancel().catch(() => undefined);
        break;
      }
    }
    const tail = decoder.decode();
    if (tail !== "") parts.push(tail);
  } finally {
    reader.releaseLock();
  }
  return parts.join("").slice(0, MAX_HTML_CHARS);
};

/**
 * Best-effort anonymous fetch from the phone (`credentials: "omit"`, zero cookies) so Instagram
 * Reels and recipe sites resolve on the user's residential/mobile network even when the server
 * sits on a datacenter VPS. Refuses local/private/credentialed URLs and returns `null` silently
 * on offline/network errors.
 */
export const distillUrlOnDevice = async (
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<CaptureMetaPage | null> => {
  if (!isSafePublicHttpUrl(url)) return null;
  const parsed = new URL(url);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetchImpl(parsed.toString(), {
      method: "GET",
      redirect: "follow",
      credentials: "omit",
      signal: controller.signal,
      headers: {
        "User-Agent": MOBILE_SAFARI_UA,
        Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
        "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.8",
      },
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return null;
    }
    const finalUrl = response.url || parsed.toString();
    if (!isSafePublicHttpUrl(finalUrl)) {
      await response.body?.cancel().catch(() => undefined);
      return null;
    }
    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    if (
      contentType !== "" &&
      !contentType.includes("text/html") &&
      !contentType.includes("application/xhtml")
    ) {
      await response.body?.cancel().catch(() => undefined);
      return null;
    }
    const html = await readCappedResponseText(response);
    return distillHtmlToPageMeta(html, finalUrl);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};
