import { scrubCaptureText, scrubJsonLdBlock } from "@forkcast/core/capture";
import {
  type CaptureMeta,
  type CaptureReasonCode,
  EVIDENCE_KINDS,
  RECIPE_LIMITS,
} from "@forkcast/core/contracts";
import type { FetchedPage } from "../../../../infra/adapters/http/port";
import { type Evidence, type EvidenceDraft, publicUrl } from "../domain/evidence";
import type { NeedsInput } from "../domain/outcome";
import type { CaptureSource } from "./source";

export interface PageInput {
  readonly url: string;
  readonly localeHint: string | null;
  readonly snapshot: readonly Pick<Evidence, "kind" | "textContent" | "meta">[];
}

interface PageContent extends Partial<FetchedPage> {
  readonly caption?: string | null;
}

type PageResult =
  | NeedsInput
  | {
      readonly kind: "acquired";
      readonly page?: PageContent;
      readonly emptyReason?: CaptureReasonCode;
    };

export interface PageReader {
  fetchPage(): Promise<NeedsInput | { readonly kind: "acquired"; readonly page?: FetchedPage }>;
}

export interface UrlSource
  extends CaptureSource<PageInput, PageReader, PageResult | Promise<PageResult>> {
  readonly match: (input: PageInput) => number | null;
}

const clean = (text: string | null | undefined, limit: number) =>
  scrubCaptureText(text ?? "", limit) || null;

type PageEvidence =
  | { readonly source: "client"; readonly page: NonNullable<CaptureMeta["page"]> }
  | { readonly source: "fetched"; readonly page: PageContent };

export const distillPage = ({ source, page }: PageEvidence) => {
  const partKey = source === "client" ? "client_page" : "url";
  const title = clean(page.title, 500);
  const description = clean(page.description, 8_000);
  const author = clean(page.author, source === "client" ? 300 : 2_000);
  const canonicalUrl =
    source === "client"
      ? (page.canonicalUrl?.split(/[?#]/, 1)[0] ?? null)
      : (publicUrl(page.canonicalUrl ?? null) ?? null);
  const rows: EvidenceDraft[] = [];
  if (title || description || author || canonicalUrl) {
    const meta =
      source === "client"
        ? {
            ...(title !== null ? { title } : {}),
            ...(description !== null ? { description } : {}),
            ...(author !== null ? { author } : {}),
            ...(canonicalUrl !== null ? { canonicalUrl } : {}),
          }
        : {
            finalUrl: publicUrl(page.finalUrl ?? null) ?? null,
            statusCode: page.statusCode ?? null,
            title,
            description,
            canonicalUrl,
            author,
          };
    rows.push({
      partKey,
      ordinal: 0,
      kind: EVIDENCE_KINDS.PAGE_META,
      role: `${source}_page_meta`,
      textContent: [title, description].filter(Boolean).join("\n") || null,
      meta,
    });
  }

  for (const [ordinal, raw] of (page.jsonLd ?? []).entries()) {
    const block = scrubJsonLdBlock(raw);
    if (block === null) continue;
    rows.push({
      partKey,
      ordinal,
      kind: EVIDENCE_KINDS.JSONLD,
      role: `${source}_jsonld`,
      textContent: block,
    });
  }
  const mainText = clean(page.mainText, source === "client" ? 100_000 : 40_000);
  if (mainText) {
    rows.push({
      partKey,
      ordinal: 0,
      kind: EVIDENCE_KINDS.PAGE_TEXT,
      role: `${source}_page_text`,
      textContent: mainText,
    });
  }
  const caption = source === "fetched" ? clean(page.caption, 100_000) : null;
  if (caption) {
    rows.push({
      partKey,
      ordinal: 0,
      kind: EVIDENCE_KINDS.CAPTION,
      role: "caption",
      textContent: caption,
    });
  }
  return { rows, titleHint: clean(page.title, RECIPE_LIMITS.title) };
};
