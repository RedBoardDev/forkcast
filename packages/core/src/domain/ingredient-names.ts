import { normalizeIngredientAlias, normalizeSearchText } from "./search";

const prefix =
  /^(?:(?:very|finely|roughly|coarsely|freshly|lightly|thinly|peeled and|bien|finement|tres) )?(?:small|medium|large|extra large|chopped|diced|sliced|minced|shredded|grated|crushed|peeled|crumbled|softened|beaten|packed|melted|sifted|fresh|ripe|petits?|petites?|gros|grosses?|beaux?|belles?|moyennes?|moyens?|iso|isoa|isot|suuri|suurta|pieni|pienta|keskikokoinen|tuoretta|tuoreita|hienonnettua|raastettua|silputtua|viipaloitua|kuorittua) /;
const suffix =
  / (?:bien |finement |tres |finely |freshly |roughly |coarsely |thinly )?(?:diced|sliced|chopped|grated|peeled|crushed|softened|melted|minced|crumbled|beaten|juiced|murs?|mures?|frais|fraiches?|cisele(?:e?s?)|hache(?:e?s?)|emince(?:e?s?)|epluche(?:e?s?)|rape(?:e?s?)|mou|ramolli|fondu|ecrase(?:e?s?)|moyens?|moyennes?|petits?|petites?|en des|en petits des|en rondelles|hienonnettuna|silputtuna|viipaleina|raastettuna|kuutioina|rouhittuna|rouhittua)$/;

export const ingredientRequiresReview = (note: string | null | undefined) =>
  !!note &&
  /\b(?:or|ou|tai|vai|instead|substitute|alternative|sans|vegan|vegetal(?:e)?|vegetarian|vegetarien(?:ne)?|gluten|dairy|lactose|laktoositon|gluteeniton|maidoton|vegaaninen)\b/.test(
    normalizeSearchText(note),
  );

export const canRememberIngredientName = (name: string) =>
  !/\b(?:ou|or|tai|vai|instead|substitute|alternative)\b/.test(normalizeSearchText(name));

// Try the complete name first. “Crème fraîche” and “fresh yeast” have their own identities.
export const ingredientNameForms = (name: string): string[] => {
  const full = normalizeIngredientAlias(name)
    .replace(/[*†]+$/u, "")
    .trim();
  if (!full) return [];
  const forms = [full];
  let rest = full;
  for (let n = 0; n < 5; n++) {
    const withoutPrefix = rest.replace(prefix, "");
    const next = (withoutPrefix === rest ? rest.replace(suffix, "") : withoutPrefix).trim();
    if (!next || next === rest) break;
    forms.push(next);
    rest = next;
  }
  return forms;
};

export const resolveIngredientIds = (
  name: string,
  lookup: (form: string) => Iterable<string> | undefined,
): string[] => {
  for (const form of ingredientNameForms(name)) {
    const ids = lookup(form);
    if (ids) {
      const matches = [...ids];
      if (matches.length) return matches;
    }
  }
  return [];
};

interface SavedIngredient {
  readonly ingredientId: string | null;
  readonly matchStatus?: string | undefined;
  readonly note?: string | null | undefined;
}
interface IngredientNode {
  readonly parentId: string | null;
  readonly locked?: boolean;
}

export const savedIngredientNeedsReview = (line: SavedIngredient) =>
  line.matchStatus === "manual"
    ? line.ingredientId === null
    : line.matchStatus === "ambiguous" || ingredientRequiresReview(line.note);

export const canResolveSavedName = (line: SavedIngredient) =>
  (line.matchStatus === "matched" || line.matchStatus === "unmatched") &&
  !savedIngredientNeedsReview(line);

// Only a unique, direct variant may refine an older automatic match. Manual links
// and removals are authoritative, even after a catalog update.
export const refineIngredientId = (
  line: SavedIngredient,
  name: string,
  lookup: (form: string) => Iterable<string> | undefined,
  byId: ReadonlyMap<string, IngredientNode>,
): string | null => {
  const saved = line.ingredientId;
  if (line.matchStatus !== "matched" || !saved || !canResolveSavedName(line)) return saved;
  const parent = byId.get(saved);
  if (!parent || parent.locked) return saved;
  const ids = resolveIngredientIds(name, lookup);
  const target = ids.length === 1 ? ids[0] : undefined;
  if (!target || target === saved) return saved;
  const child = byId.get(target);
  return child?.parentId === saved && !child.locked ? target : saved;
};
