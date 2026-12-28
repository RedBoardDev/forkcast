import type { Line } from "@forkcast/core/contracts";
import {
  type CatalogEntry,
  refineIngredientId,
  resolveIngredientIds,
  savedIngredientNeedsReview,
} from "@forkcast/core/domain";
import type { SearchCatalog } from "../../../catalog/exposed";

type IndexLine = Pick<Line, "ingredientId" | "nameText" | "rawText" | "note" | "optional"> & {
  readonly matchStatus: string;
};

const ingredientFor = (line: IndexLine, name: string, catalog: SearchCatalog) => {
  if (savedIngredientNeedsReview(line)) return undefined;
  const lookup = (form: string) => catalog.aliasToIds.get(form);
  const id = refineIngredientId(line, name, lookup, catalog.byId);
  const saved = id ? catalog.byId.get(id) : undefined;
  if (saved || line.matchStatus !== "unmatched") return saved;
  const candidates = resolveIngredientIds(name, lookup);
  return candidates.length === 1 && candidates[0] ? catalog.byId.get(candidates[0]) : undefined;
};

const titleMentions = (paddedTitle: string, entry: CatalogEntry) =>
  entry.aliasesNorm.some((alias) => {
    const phrase = alias.replace(/[^a-z0-9]+/g, " ").trim();
    return phrase.length >= 3 && paddedTitle.includes(` ${phrase} `);
  });

export const indexIngredients = (
  lines: readonly IndexLine[],
  normalizedTitle: string,
  catalog: SearchCatalog,
) => {
  const title = ` ${normalizedTitle.replace(/[^a-z0-9]+/g, " ").trim()} `;
  const terms = new Set<string>();
  const directIngIds = new Set<string>();
  const directKeys = new Set<string>();
  const expandedIngIds = new Set<string>();
  const expandedKeys = new Set<string>();
  const titleIngIds = new Set<string>();
  const primaryIngIds = new Set<string>();
  let unresolvedIngredientCount = 0;

  for (const [position, line] of lines.entries()) {
    const name = line.nameText || line.rawText;
    terms.add(name);
    const entry = ingredientFor(line, name, catalog);
    // A name can help retrieval while the dietary classification remains unverified.
    if (!entry || catalog.unverifiedIds.has(entry.id) || line.matchStatus === "unmatched")
      unresolvedIngredientCount++;
    if (!entry) continue;
    if (position < 3 && !line.optional) {
      for (const id of entry.ancestorIds) primaryIngIds.add(id);
    }
    if (directIngIds.has(entry.id)) continue;
    directIngIds.add(entry.id);
    directKeys.add(entry.key);
    for (const alias of entry.aliasesNorm) terms.add(alias);

    let inTitle = false;
    for (const id of entry.ancestorIds) {
      const ancestor = catalog.byId.get(id);
      if (!ancestor) continue;
      expandedIngIds.add(ancestor.id);
      expandedKeys.add(ancestor.key);
      inTitle ||= titleMentions(title, ancestor);
    }
    if (inTitle) {
      for (const id of entry.ancestorIds) titleIngIds.add(id);
    }
  }

  return {
    terms,
    directIngIds,
    directKeys,
    expandedIngIds,
    expandedKeys,
    titleIngIds,
    primaryIngIds,
    unresolvedIngredientCount,
  };
};
