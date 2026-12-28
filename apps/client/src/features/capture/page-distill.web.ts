import type { CaptureMetaInput } from "@forkcast/core/contracts";

export { budgetCaptureMeta, shouldDistillPageMeta } from "./page-distill-pure";

type CaptureMetaPage = NonNullable<CaptureMetaInput["page"]>;

/** Browser CORS prevents arbitrary third-party page fetches; the server fetcher handles web URLs. */
export const distillUrlOnDevice = async (_url: string): Promise<CaptureMetaPage | null> => null;
