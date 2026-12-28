const ALLOWED_SHARE_FRAGMENTS: ReadonlySet<string> = new Set([
  "",
  "#media",
  "#file",
  "#weburl",
  "#text",
]);

const isValidForkcastShareDeepLink = (rawPath: string): boolean => {
  const trimmed = rawPath.trim();
  if (!trimmed.toLowerCase().startsWith("forkcast://")) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "forkcast:") return false;
    if (parsed.host.toLowerCase() === "inline-share") {
      const shareType = parsed.searchParams.get("type");
      return shareType === "weburl" || shareType === "text";
    }
    if (!/^dataUrl=.+/i.test(parsed.host)) return false;
    return ALLOWED_SHARE_FRAGMENTS.has(parsed.hash.toLowerCase());
  } catch {
    return false;
  }
};

/**
 * Intercepts valid expo-share-intent deep links (`forkcast://dataUrl=...`) so Expo Router keeps
 * the user on a valid route while `CaptureShareHost` reads and enqueues the shared payload.
 */
export function redirectSystemPath({
  path,
  initial,
}: {
  readonly path: string;
  readonly initial: boolean;
}): string | null {
  if (isValidForkcastShareDeepLink(path)) {
    return initial ? "/" : null;
  }
  return path;
}
