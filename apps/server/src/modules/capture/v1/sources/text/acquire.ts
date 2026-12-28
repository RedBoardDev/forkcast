import { scrubCaptureText } from "@forkcast/core/capture";
import { type CaptureMeta, EVIDENCE_KINDS } from "@forkcast/core/contracts";
import type { EvidenceDraft } from "../../domain/evidence";
import type { CaptureSource } from "../source";

type TextSource = CaptureSource<Pick<CaptureMeta, "text" | "note">, void, EvidenceDraft[]>;

export const textSource: TextSource = {
  id: "text",
  rev: 1,
  acquire({ text, note }) {
    const rows: EvidenceDraft[] = [];
    const primary = scrubCaptureText(text ?? "", 100_000);
    const annotation = scrubCaptureText(note ?? "", 10_000);
    if (primary !== "") {
      rows.push({
        partKey: "input",
        ordinal: 0,
        kind: EVIDENCE_KINDS.USER_TEXT,
        role: "primary_text",
        textContent: primary,
      });
    }
    if (annotation !== "") {
      rows.push({
        partKey: "note",
        ordinal: 1,
        kind: EVIDENCE_KINDS.USER_TEXT,
        role: "user_note",
        textContent: annotation,
      });
    }
    return rows;
  },
};
