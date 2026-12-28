import { isInstagramUrl } from "@forkcast/core/capture";
import { CAPTURE_REASON_CODES } from "@forkcast/core/contracts";
import type { UrlSource } from "../page";

export const instagramSource: UrlSource = {
  id: "social.instagram",
  rev: 1,
  match: ({ url }) => (isInstagramUrl(URL.parse(url)?.href ?? url) ? 100 : null),
  acquire({ snapshot }) {
    // Defer the empty-page decision until companion speech, text and photos are available.
    return snapshot.length === 0
      ? { kind: "acquired", emptyReason: CAPTURE_REASON_CODES.LOGIN_WALL }
      : { kind: "acquired" };
  },
};
