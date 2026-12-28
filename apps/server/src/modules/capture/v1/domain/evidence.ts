import { extractSchemaOrgRecipe } from "@forkcast/core/capture";
import { EVIDENCE_KINDS, type EvidenceKind } from "@forkcast/core/contracts";

export interface AssetRef {
  readonly id: string;
  readonly storageKey: string;
  readonly mimeType: string;
  readonly width: number | null;
  readonly height: number | null;
  readonly thumbhash: string | null;
}

export interface Evidence {
  readonly id: string;
  readonly partKey: string;
  readonly ordinal: number;
  readonly kind: EvidenceKind;
  readonly textContent: string | null;
  readonly asset: AssetRef | null;
  readonly inheritedFromId: string | null;
  readonly expiresAt: Date | null;
  readonly meta: unknown;
}

export interface EvidenceDraft {
  readonly partKey: string;
  readonly ordinal: number;
  readonly kind: "page_meta" | "page_text" | "caption" | "jsonld" | "transcript" | "user_text";
  readonly role: string;
  readonly textContent: string | null;
  readonly meta?: Record<
    string,
    string | number | null | { startSec: number; endSec: number; text: string }[]
  >;
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const hasText = (row: Pick<Evidence, "textContent">): row is { textContent: string } =>
  row.textContent !== null && row.textContent.trim() !== "";

export const readSchemaRecipe = (
  evidence: readonly Pick<Evidence, "kind" | "textContent">[],
  sourceUrl: string | null,
  localeHint: string | null,
) => {
  const blocks = evidence.flatMap((row) =>
    row.kind === EVIDENCE_KINDS.JSONLD && hasText(row) ? [row.textContent] : [],
  );
  return blocks.length === 0
    ? null
    : extractSchemaOrgRecipe(blocks, {
        sourceUrl,
        languageHint: localeHint ?? undefined,
      });
};

export const publicUrl = (rawUrl: string | null): string | undefined => {
  const url = rawUrl === null ? null : URL.parse(rawUrl);
  if (url === null || (url.protocol !== "http:" && url.protocol !== "https:")) return undefined;
  return `${url.protocol}//${url.host}${url.pathname === "/" ? "" : url.pathname}`;
};
