export interface FetchedPage {
  readonly finalUrl: string;
  readonly statusCode: number;
  readonly title: string | null;
  readonly description: string | null;
  readonly canonicalUrl: string | null;
  readonly author: string | null;
  readonly jsonLd: readonly string[];
  readonly mainText: string | null;
}

export interface PageFetchPort {
  fetchPage(url: string, options?: { readonly signal?: AbortSignal }): Promise<FetchedPage>;
}
