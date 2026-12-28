import { parseHTML } from "linkedom";
import { z } from "zod";

const pageSchema = z.object({
  props: z.object({ pageProps: z.object({ apolloState: z.record(z.string(), z.unknown()) }) }),
});

export const publicCatalog = (html: string) => {
  const raw = parseHTML(html).document.querySelector("script#__NEXT_DATA__")?.textContent;
  if (!raw) return null;
  try {
    return pageSchema.parse(JSON.parse(raw)).props.pageProps.apolloState;
  } catch {
    return null;
  }
};
