import { normalizeIngredientAlias } from "@forkcast/core/domain";

// Postgres retains punctuation in name_norm. Limit candidates by the first
// word and let the shared resolver check the entire apostrophe or hyphen variant.
export const aliasFilter = (names: readonly string[]) => {
  const prefixes = new Set<string>();
  for (const name of names) {
    const parts = normalizeIngredientAlias(name).split(" ");
    if (parts.length > 1 && parts[0]) prefixes.add(parts[0]);
  }
  return [
    { nameNorm: { in: [...names] } },
    ...[...prefixes].map((prefix) => ({ nameNorm: { startsWith: prefix } })),
  ];
};
