import { filterParams, type LibraryFilters } from "../library/queries";

export const searchInput = (filters: LibraryFilters, ingredientId?: string) => ({
  q: filters.q.trim(),
  lang: "fr" as const,
  limit: 30,
  ...filterParams(filters),
  ...(ingredientId === undefined ? {} : { ingredientId }),
});

export const dietSuggestion = (text: string, label: string) => {
  const query = text.trim();
  const match = new RegExp(`(?:^|\\s)${label}(?=\\s|$)`, "iu");
  const active = match.test(query);
  const next = active ? query.replace(match, "").trim() : [query, label].filter(Boolean).join(" ");
  return { active, next };
};
