import { scoreEvidenceSufficiency } from "@forkcast/core/capture";
import { EVIDENCE_KINDS } from "@forkcast/core/contracts";
import { hasText, readSchemaRecipe } from "../../domain/evidence";
import type { UrlSource } from "../page";

export const webSource: UrlSource = {
  id: "web",
  rev: 1,
  match: () => 0,
  acquire({ snapshot, url, localeHint }, reader) {
    if (readSchemaRecipe(snapshot, url, localeHint)?.isComplete) return { kind: "acquired" };
    const texts = snapshot.flatMap((row) =>
      row.kind !== EVIDENCE_KINDS.JSONLD && hasText(row) ? [row.textContent] : [],
    );
    if (scoreEvidenceSufficiency({ texts }).level !== "weak") return { kind: "acquired" };
    return reader.fetchPage();
  },
};
