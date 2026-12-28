import { detectSourceKind, normalizeCaptureUrl, scrubCaptureText } from "@forkcast/core/capture";
import type { CaptureMeta } from "@forkcast/core/contracts";
import { distillPage } from "../../sources/page";
import { sources } from "../../sources/registry";

const textHint = (text: string | undefined) => {
  if (text === undefined) return null;
  return scrubCaptureText(text, 120).split("\n")[0]?.trim() || null;
};

export const prepareCaptureInput = (meta: CaptureMeta) => {
  const page =
    meta.page === undefined ? undefined : distillPage({ source: "client", page: meta.page });
  const textSource = meta.inputKind === "prompt" ? sources.prompt : sources.text;
  const evidence = textSource.acquire({ text: meta.text, note: meta.note });
  if (page !== undefined) evidence.push(...page.rows);
  const url = meta.url ?? null;
  return {
    sourceUrl: url,
    sourceUrlNorm: url === null ? null : normalizeCaptureUrl(url),
    sourceKind: url === null ? null : detectSourceKind(url),
    localeHint: meta.localeHint ?? null,
    titleHint:
      page?.titleHint ??
      textHint(meta.text) ??
      (url === null ? null : (URL.parse(url)?.hostname ?? null)),
    evidence,
  };
};
