import { normalizeSearchText } from "@forkcast/core/domain";

export const productMaps = (xml: string): string[] =>
  [
    ...new Set(
      [
        ...xml.matchAll(/<loc>https:\/\/www\.s-kaupat\.fi(\/sitemap_products_\d+\.xml)<\/loc>/g),
      ].flatMap((m) => m[1] ?? []),
    ),
  ].slice(0, 8);

export interface ProductEntry {
  readonly id: string;
  readonly label: string;
}
export const productEntries = (xml: string): ProductEntry[] => {
  const entries: ProductEntry[] = [];
  for (const [, slug, id] of xml.matchAll(
    /<loc>https:\/\/www\.s-kaupat\.fi\/tuote\/([a-z0-9-]+)\/(\d{8,14})<\/loc>/g,
  )) {
    if (slug && id) entries.push({ id, label: slug.replaceAll("-", " ") });
  }
  return entries;
};

export const productNumber = (query: string): string | null => {
  if (/^\d{8,14}$/.test(query)) return query;
  return (
    /^https:\/\/(?:www\.)?s-kaupat\.fi\/tuote\/(?:[a-z0-9-]+\/)?(\d{8,14})\/?(?:[?#].*)?$/i.exec(
      query,
    )?.[1] ?? null
  );
};
const termScore = (label: string, term: string): number => {
  if (` ${label} `.includes(` ${term} `)) return 100;
  if (` ${label}`.includes(` ${term}`)) return 60;
  if (term.length >= 4 && label.includes(term)) return 25;
  return 0;
};

const excluded =
  /\b(?:ravintola|lasipurkki|vartalonkuorinta|shampoo|epsom|saippua|kylpysuola|pyykinpesuaine)\b/;
const houseBrand = /^(?:kotimaista|coop|xtra) /;
const declaredSize = /(?:^| )\d+ ?(?:kg|g|l|ml|kpl)\b/;

const scoreProduct = (label: string, terms: readonly string[], phrase: string) => {
  let score = 0;
  for (const term of terms) {
    const value = termScore(label, term);
    if (value === 0) return null;
    score += value;
  }
  return (
    score -
    label.length / 2 +
    (declaredSize.test(label) ? 15 : 0) +
    (label.replace(houseBrand, "") === phrase ? 32 : 0) +
    (houseBrand.test(label) ? 14 : 0)
  );
};

const rankProducts = (
  entries: readonly ProductEntry[],
  terms: readonly string[],
  limit: number,
) => {
  const phrase = terms.join(" ");
  const top: { id: string; score: number }[] = [];
  for (const { id, label } of entries) {
    const score = scoreProduct(label, terms, phrase);
    if (score === null || (top.length === limit && score <= (top[limit - 1]?.score ?? -Infinity)))
      continue;
    const duplicate = top.findIndex((p) => p.id === id);
    if (duplicate >= 0) {
      if ((top[duplicate]?.score ?? -Infinity) >= score) continue;
      top.splice(duplicate, 1);
    }
    const position = top.findIndex((p) => p.score < score);
    top.splice(position === -1 ? top.length : position, 0, { id, score });
    if (top.length > limit) top.pop();
  }
  return top.map((p) => p.id);
};

// Short search terms only match word prefixes. Longer Finnish compounds can
// match inside a word, so all of their three-letter windows must be present.
export const createProductIndex = (entries: readonly ProductEntry[]) => {
  const postings = new Map<string, ProductEntry[]>();
  const add = (key: string, entry: ProductEntry) => {
    const bucket = postings.get(key);
    if (!bucket) postings.set(key, [entry]);
    else if (bucket[bucket.length - 1] !== entry) bucket.push(entry);
  };
  for (const entry of entries) {
    if (excluded.test(entry.label)) continue;
    for (const word of entry.label.split(" ")) {
      if (!word) continue;
      add(word.slice(0, 1), entry);
      if (word.length >= 2) add(word.slice(0, 2), entry);
      for (let i = 0; i + 3 <= word.length; i++) add(word.slice(i, i + 3), entry);
    }
  }

  return (query: string, limit = 6): string[] => {
    const terms = normalizeSearchText(query).match(/[a-z0-9]+/g) ?? [];
    if (!terms.length || terms.length > 10 || limit < 1) return [];
    let smallest: ProductEntry[] | undefined;
    for (const term of terms) {
      for (let i = 0; i < Math.max(1, term.length - 2); i++) {
        const bucket = postings.get(term.slice(i, i + 3));
        if (!bucket) return [];
        if (!smallest || bucket.length < smallest.length) smallest = bucket;
      }
    }
    return rankProducts(smallest ?? [], terms, Math.min(limit, 6));
  };
};
