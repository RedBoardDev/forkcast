import { isSocialHost, scoreEvidenceSufficiency } from "@forkcast/core/capture";
import { EVIDENCE_KINDS } from "@forkcast/core/contracts";
import type { UrlSource } from "../page";

export const socialSource: UrlSource = {
  id: "social",
  rev: 1,
  match: ({ url }) => (isSocialHost(url) ? 10 : null),
  acquire({ snapshot }, reader) {
    if (snapshot.some((row) => row.kind !== EVIDENCE_KINDS.CAPTION)) return { kind: "acquired" };
    const texts = snapshot.map((row) => row.textContent ?? "");
    return scoreEvidenceSufficiency({ texts }).level === "weak"
      ? reader.fetchPage()
      : { kind: "acquired" };
  },
};
