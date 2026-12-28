type DietFlag = "vegetarian" | "vegan" | "dairy_free" | "gluten_free";
type CourseTag = "main" | "dessert" | "soup" | "salad" | "appetizer" | "breakfast";
export type SearchSeasonTag = "summer" | "winter" | "autumn" | "spring";
type VibeTag = "comfort" | "spicy" | "light" | "fresh" | "budget" | "warm" | "creamy";

export interface CatalogIngredientRow {
  readonly id: string;
  readonly key: string;
  readonly parentId: string | null;
  readonly locked?: boolean;
  readonly categoryKey: string | null;
  readonly idf: number;
  readonly aliases: readonly {
    readonly lang: string;
    readonly name: string;
    readonly nameNorm: string;
    readonly isPrimary: boolean;
  }[];
}

export interface CatalogEntry {
  readonly id: string;
  readonly key: string;
  readonly parentId: string | null;
  readonly locked?: boolean;
  readonly categoryKey: string | null;
  readonly idf: number;
  readonly primaryName: string;
  readonly descendantIds: readonly string[];
  readonly ancestorIds: readonly string[];
  readonly aliasesNorm: readonly string[];
}

export interface CatalogIndex {
  readonly byId: ReadonlyMap<string, CatalogEntry>;
  readonly byKey: ReadonlyMap<string, CatalogEntry>;
  readonly aliasToIds: ReadonlyMap<string, readonly string[]>;
  readonly maxPhraseWords: number;
}

export interface AliasMatch {
  readonly ingredientId: string;
  readonly key: string;
  readonly label: string;
  readonly matchedPhrase: string;
  readonly startToken: number;
  readonly endToken: number;
  readonly exact: boolean;
  readonly candidateIds: readonly string[];
  readonly ambiguous: boolean;
}

export interface ParsedNaturalQuery {
  readonly raw: string;
  readonly normalized: string;
  readonly includeIngredients: readonly {
    readonly id: string;
    readonly key: string;
    readonly label: string;
  }[];
  readonly excludeIngredients: readonly {
    readonly id: string;
    readonly key: string;
    readonly label: string;
  }[];
  readonly dietFlags: readonly DietFlag[];
  readonly maxTotalMin: number | null;
  readonly isQuick: boolean;
  readonly courses: readonly CourseTag[];
  readonly seasons: readonly SearchSeasonTag[];
  readonly vibes: readonly VibeTag[];
  readonly residualTokens: readonly string[];
  readonly hasStructuredConstraint: boolean;
}

interface VibeScores {
  readonly comfort: number;
  readonly spicy: number;
  readonly light: number;
  readonly fresh: number;
  readonly budget: number;
  readonly warm: number;
  readonly creamy: number;
}

const compareAscii = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export const normalizeSearchText = (input: string): string =>
  input
    .replaceAll("œ", "oe")
    .replaceAll("Œ", "OE")
    .replaceAll("æ", "ae")
    .replaceAll("Æ", "AE")
    .replaceAll("ß", "ss")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();

export const normalizeIngredientAlias = (text: string) =>
  normalizeSearchText(text).replace(/['’-]/g, " ").replace(/\s+/g, " ").trim();

export const extractSafeTokens = (input: string): string[] => {
  const norm = normalizeSearchText(input);
  const matches = norm.match(/[a-z0-9]+/g) ?? [];
  return matches.filter((token) => token.length >= 2);
};

export const buildPrefixTsQuery = (tokens: readonly string[]): string | null => {
  if (tokens.length === 0) return null;
  const capped = tokens.slice(0, 12);
  return capped
    .map((token, idx) => (idx === capped.length - 1 && token.length >= 2 ? `${token}:*` : token))
    .join(" & ");
};

const damerauLevenshtein = (a: string, b: string): number => {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 2) return 3;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) {
    const row = dp[i];
    if (row !== undefined) row[0] = i;
  }
  const firstRow = dp[0];
  if (firstRow !== undefined) {
    for (let j = 0; j <= n; j++) firstRow[j] = j;
  }
  for (let i = 1; i <= m; i++) {
    const row = dp[i];
    const prevRow = dp[i - 1];
    const prev2Row = dp[i - 2];
    if (row === undefined || prevRow === undefined) continue;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        (prevRow[j] ?? 3) + 1,
        (row[j - 1] ?? 3) + 1,
        (prevRow[j - 1] ?? 3) + cost,
      );
      if (
        i > 1 &&
        j > 1 &&
        prev2Row !== undefined &&
        a[i - 1] === b[j - 2] &&
        a[i - 2] === b[j - 1]
      ) {
        val = Math.min(val, (prev2Row[j - 2] ?? 3) + 1);
      }
      row[j] = val;
    }
  }
  return dp[m]?.[n] ?? 3;
};

// A name can refer to different foods across languages, such as Finnish and English paprika.
export const createIngredientAliases = (language?: string) => {
  const preferredLang = language?.split("-")[0]?.toLowerCase();
  const all = new Map<string, Set<string>>();
  const preferred = new Map<string, Set<string>>();
  const put = (map: Map<string, Set<string>>, name: string, id: string) => {
    const ids = map.get(name) ?? new Set<string>();
    ids.add(id);
    map.set(name, ids);
  };
  return {
    add(name: string, lang: string, id: string) {
      put(all, name, id);
      if (lang === preferredLang) put(preferred, name, id);
    },
    names: () => all.keys(),
    get: (name: string): ReadonlySet<string> | undefined => preferred.get(name) ?? all.get(name),
  };
};

export const buildCatalogIndex = (
  rows: readonly CatalogIngredientRow[],
  preferredLang?: string,
): CatalogIndex => {
  const childrenMap = new Map<string, string[]>();
  const parentMap = new Map<string, string | null>();
  for (const row of rows) {
    parentMap.set(row.id, row.parentId);
    if (row.parentId !== null) {
      const list = childrenMap.get(row.parentId) ?? [];
      list.push(row.id);
      childrenMap.set(row.parentId, list);
    }
  }

  const getDescendants = (id: string): string[] => {
    const out = new Set<string>([id]);
    const stack = [id];
    while (stack.length > 0) {
      const cur = stack.pop();
      if (cur === undefined) break;
      for (const child of childrenMap.get(cur) ?? []) {
        if (!out.has(child)) {
          out.add(child);
          stack.push(child);
        }
      }
    }
    return [...out];
  };

  const getAncestors = (id: string): string[] => {
    const out: string[] = [id];
    const seen = new Set<string>([id]);
    let cur = parentMap.get(id) ?? null;
    while (cur !== null && !seen.has(cur)) {
      seen.add(cur);
      out.push(cur);
      cur = parentMap.get(cur) ?? null;
    }
    return out;
  };

  const byId = new Map<string, CatalogEntry>();
  const byKey = new Map<string, CatalogEntry>();
  const aliases = createIngredientAliases(preferredLang);
  const labelLang = preferredLang?.split("-")[0]?.toLowerCase() ?? "fr";
  let maxPhraseWords = 1;

  for (const row of rows) {
    const primaryPreferred = row.aliases.find((a) => a.lang === labelLang && a.isPrimary);
    const primaryAny = row.aliases.find((a) => a.isPrimary);
    const primaryName =
      primaryPreferred?.name ?? primaryAny?.name ?? row.aliases[0]?.name ?? row.key;

    const aliasesNorm: string[] = [];
    for (const alias of row.aliases) {
      const clean = normalizeIngredientAlias(alias.nameNorm || alias.name);
      if (clean === "") continue;
      if (!aliasesNorm.includes(clean)) aliasesNorm.push(clean);
      aliases.add(clean, alias.lang, row.id);
      const words = clean.split(" ").length;
      if (words > maxPhraseWords) maxPhraseWords = words;
    }

    const entry: CatalogEntry = {
      id: row.id,
      key: row.key,
      parentId: row.parentId,
      locked: row.locked ?? false,
      categoryKey: row.categoryKey,
      idf: row.idf || 1.0,
      primaryName,
      descendantIds: getDescendants(row.id),
      ancestorIds: getAncestors(row.id),
      aliasesNorm,
    };
    byId.set(row.id, entry);
    byKey.set(row.key, entry);
  }

  const sortedAliasToIds = new Map<string, readonly string[]>();
  const sortedAliases = [...aliases.names()].sort(compareAscii);
  for (const alias of sortedAliases) {
    const ids = aliases.get(alias);
    if (ids === undefined) continue;
    const orderedIds = [...ids].sort((a, b) => {
      const keyA = byId.get(a)?.key ?? a;
      const keyB = byId.get(b)?.key ?? b;
      return compareAscii(keyA, keyB) || compareAscii(a, b);
    });
    sortedAliasToIds.set(alias, orderedIds);
  }

  return {
    byId,
    byKey,
    aliasToIds: sortedAliasToIds,
    maxPhraseWords: Math.min(maxPhraseWords, 4),
  };
};

export const matchCatalogIngredients = (
  tokens: readonly string[],
  catalog: CatalogIndex,
): { readonly matches: AliasMatch[]; readonly unmatchedTokens: string[] } => {
  const matches: AliasMatch[] = [];
  const consumed = new Array<boolean>(tokens.length).fill(false);

  // Longest-phrase-first prevents "lait de coco" splitting into "lait" or "beurre de cacahuete" into "beurre".
  for (let len = Math.min(catalog.maxPhraseWords, tokens.length); len >= 1; len--) {
    for (let i = 0; i <= tokens.length - len; i++) {
      let anyUsed = false;
      for (let k = i; k < i + len; k++) {
        if (consumed[k]) {
          anyUsed = true;
          break;
        }
      }
      if (anyUsed) continue;
      const phrase = tokens.slice(i, i + len).join(" ");
      const ids = catalog.aliasToIds.get(phrase);
      const firstId = ids?.[0];
      if (ids !== undefined && firstId !== undefined) {
        const entry = catalog.byId.get(firstId);
        if (entry !== undefined) {
          matches.push({
            ingredientId: entry.id,
            key: entry.key,
            label: entry.primaryName,
            matchedPhrase: phrase,
            startToken: i,
            endToken: i + len,
            exact: true,
            candidateIds: [...ids],
            ambiguous: ids.length > 1,
          });
          for (let k = i; k < i + len; k++) consumed[k] = true;
        }
      }
    }
  }

  for (let i = 0; i < tokens.length; i++) {
    if (consumed[i]) continue;
    const tok = tokens[i];
    if (tok === undefined || tok.length < 5) continue;

    const candidates = [tok.replace(/s$/, ""), tok.replace(/es$/, "")].filter(
      (candidate) => candidate !== tok && candidate.length >= 4,
    );
    let found = false;
    for (const candidate of candidates) {
      const ids = catalog.aliasToIds.get(candidate);
      const firstId = ids?.[0];
      if (ids !== undefined && firstId !== undefined) {
        const entry = catalog.byId.get(firstId);
        if (entry !== undefined) {
          matches.push({
            ingredientId: entry.id,
            key: entry.key,
            label: entry.primaryName,
            matchedPhrase: tok,
            startToken: i,
            endToken: i + 1,
            exact: false,
            candidateIds: [...ids],
            ambiguous: ids.length > 1,
          });
          consumed[i] = true;
          found = true;
          break;
        }
      }
    }
    if (found) continue;

    let bestIds: string[] = [];
    let bestDist = 2;
    for (const [alias, ids] of catalog.aliasToIds.entries()) {
      if (alias.includes(" ") || alias.length < 5) continue;
      if (Math.abs(alias.length - tok.length) > 1) continue;
      const dist = damerauLevenshtein(tok, alias);
      if (dist < bestDist) {
        bestDist = dist;
        bestIds = [...ids];
      } else if (dist === bestDist && bestDist < 2) {
        for (const id of ids) {
          if (!bestIds.includes(id)) bestIds.push(id);
        }
      }
    }
    if (bestIds.length > 0) {
      bestIds.sort((a, b) => {
        const keyA = catalog.byId.get(a)?.key ?? a;
        const keyB = catalog.byId.get(b)?.key ?? b;
        return compareAscii(keyA, keyB) || compareAscii(a, b);
      });
      const firstId = bestIds[0];
      const entry = firstId === undefined ? undefined : catalog.byId.get(firstId);
      if (entry !== undefined) {
        matches.push({
          ingredientId: entry.id,
          key: entry.key,
          label: entry.primaryName,
          matchedPhrase: tok,
          startToken: i,
          endToken: i + 1,
          exact: false,
          candidateIds: bestIds,
          ambiguous: bestIds.length > 1,
        });
        consumed[i] = true;
      }
    }
  }

  const unmatchedTokens: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!consumed[i] && tok !== undefined) unmatchedTokens.push(tok);
  }
  return { matches, unmatchedTokens };
};

const CONVERSATIONAL_FILLERS: readonly RegExp[] = [
  /\b(?:qu\s+est[- ]ce\s+que\s+je\s+(?:peux|pourrais)|que\s+puis[- ]je|je\s+(?:peux|pourrais|voudrais|cherche|aimerais))\s*(?:faire|preparer|cuisiner|manger)?\b/g,
  /\b(?:quoi|que)\s+(?:faire|preparer|cuisiner|manger)\b/g,
  /\b(?:il\s+me\s+reste|j\s+ai|je\s+dispose\s+de|mes\s+restes|ce\s+qu\s+il\s+reste)\b(?!\s+envie)/g,
  /\b(?:a\s+finir|a\s+ecouler|a\s+utiliser|dans\s+(?:mon|le)\s+frigo|avec\s+mes\s+restes|recettes?|idees?|faciles?|a\s+faire|a\s+preparer)\b/g,
  /\b(?:what\s+can\s+i\s+(?:make|cook)|i\s+have|leftovers?|recipes?|in\s+my\s+fridge|use\s+up|using)\b/g,
  /\bj\s*ai\s+envie\s+d(?:\s+un|\s+une)?\b/g,
  /\bje\s+veux\b/g,
  /\bquelque\s+chose\s+de?\b/g,
  /\bun\s+truc\b/g,
  /\bune\s+idee\b/g,
  /\bpour\s+ce\s+soir\b/g,
  /\bce\s+soir\b/g,
  /\bpour\s+midi\b/g,
  /\bthis\s+evening\b/g,
  /\bfor\s+tonight\b/g,
  /\btonight\b/g,
  /\bsomething\b/g,
  /\bi\s+want\b/g,
  /\bi\s+feel\s+like\b/g,
  /\btruc\b/g,
  /\bchose\b/g,
];

const STOPWORDS = new Set([
  "le",
  "la",
  "les",
  "un",
  "une",
  "des",
  "du",
  "de",
  "d",
  "au",
  "aux",
  "et",
  "ou",
  "avec",
  "pour",
  "en",
  "dans",
  "sur",
  "par",
  "ce",
  "cette",
  "ces",
  "mon",
  "ma",
  "mes",
  "qui",
  "que",
  "quoi",
  "a",
  "l",
  "soir",
  "bien",
  "tres",
  "bon",
  "bonne",
  "the",
  "an",
  "and",
  "or",
  "with",
  "for",
  "in",
  "on",
  "of",
  "to",
  "me",
  "my",
  "very",
  "good",
  "nice",
  "simple",
  "mais",
  "seulement",
  "restes",
  "please",
  "ja",
  "tai",
  "kanssa",
  "ilman",
  "alle",
  "jotain",
]);

const DIET_PATTERNS: readonly { readonly re: RegExp; readonly flag: DietFlag }[] = [
  {
    re: /\b(?:sans\s+produits?\s+laitiers?|sans\s+laitages?|sans\s+lactose|dairy[\s-]*free|no\s+dairy|without\s+dairy|maidoton)\b/g,
    flag: "dairy_free",
  },
  {
    re: /\b(?:sans\s+gluten|gluten[\s-]*free|no\s+gluten|without\s+gluten|gluteeniton)\b/g,
    flag: "gluten_free",
  },
  {
    re: /\b(?:vegetariens?|vegetariennes?|vegetarians?|vege|veggie|kasvis(?:ruoka)?)\b/g,
    flag: "vegetarian",
  },
  {
    re: /\b(?:vegans?|veganes?|vegetaliens?|vegetaliennes?|vegaaninen)\b/g,
    flag: "vegan",
  },
];

const VIBE_PATTERNS: readonly { readonly re: RegExp; readonly vibe: VibeTag }[] = [
  {
    re: /\b(?:pas\s+(?:trop\s+)?chere?s?|petit\s+prix|economiques?|budgets?|cheap|inexpensive|edullinen)\b/g,
    vibe: "budget",
  },
  {
    re: /\b(?:reconfortants?|reconfortantes?|comfort(?:ing)?|cozy|cosy|hearty|doudou|lammittava)\b/g,
    vibe: "comfort",
  },
  {
    re: /\b(?:epices?|epicees?|piquants?|piquantes?|releves?|relevees?|spicy|fiery|hot\s+and\s+spicy|tulinen|mausteinen)\b/g,
    vibe: "spicy",
  },
  {
    re: /\b(?:legers?|legeres?|lights?|healthy|sains?|saines?|equilibres?|kevyt)\b/g,
    vibe: "light",
  },
  {
    re: /\b(?:frais|fraiches?|fraicheur|fresh|refreshing|crisp|raikas)\b/g,
    vibe: "fresh",
  },
  { re: /\b(?:chauds?|chaudes?|warming|steaming|kuuma)\b/g, vibe: "warm" },
  {
    re: /\b(?:cremeux|cremeuses?|onctueux|onctueuses?|creamy|kermainen)\b/g,
    vibe: "creamy",
  },
];

const COURSE_PATTERNS: readonly { readonly re: RegExp; readonly course: CourseTag }[] = [
  { re: /\b(?:desserts?|sucres?|patisserie)\b/g, course: "dessert" },
  { re: /\b(?:soupes?|soups?|veloutes?|potages?|broths?|keitto)\b/g, course: "soup" },
  { re: /\b(?:salades?|salads?|salaatti)\b/g, course: "salad" },
  { re: /\b(?:aperos?|aperitifs?|entrees?|starters?|appetizers?|dips?)\b/g, course: "appetizer" },
  { re: /\b(?:petit[\s-]*dejeuners?|breakfasts?|brunch)\b/g, course: "breakfast" },
  { re: /\b(?:plats?|mains?|diners?|dinners?|dejeuners?|lunch|repas)\b/g, course: "main" },
];

const SEASON_PATTERNS: readonly { readonly re: RegExp; readonly season: SearchSeasonTag }[] = [
  { re: /\b(?:ete|estival|estivale|summer|kesa)\b/g, season: "summer" },
  { re: /\b(?:hiver|hivernal|hivernale|winter|talvi)\b/g, season: "winter" },
  { re: /\b(?:automne|autumn|fall|syksy)\b/g, season: "autumn" },
  { re: /\b(?:printemps|spring|kevat)\b/g, season: "spring" },
];

const QUICK_PATTERN =
  /\b(?:rapides?|express|vite|en\s+vitesse|sur\s+le\s+pouce|quicks?|fast|nopea|easy)\b/g;

export const parseNaturalQuery = (rawInput: string, catalog: CatalogIndex): ParsedNaturalQuery => {
  const raw = rawInput.trim();
  const normBase = normalizeSearchText(raw).replace(/['’]/g, " ");

  // Preserve the difference between the conjunction "mais" and the ingredient "maïs".
  let working = normalizeSearchText(
    raw.replace(/\bmais(?=\s+(?:sans|avec|pas|je|en)\b)/gi, " "),
  ).replace(/['’]/g, " ");
  const dietFlags = new Set<DietFlag>();
  const excludeMap = new Map<string, { id: string; key: string; label: string }>();
  const courses = new Set<CourseTag>();
  const seasons = new Set<SearchSeasonTag>();
  const vibes = new Set<VibeTag>();
  let maxTotalMin: number | null = null;
  let isQuick = false;

  for (const re of CONVERSATIONAL_FILLERS) {
    working = working.replace(re, " ");
  }

  working = working
    .replace(/\b(?:(?:un|1)\s+)?quart\s+d\s+heure\b/g, "15 min")
    .replace(/\b(?:(?:une|1)\s+)?demi[- ]heure\b/g, "30 min")
    .replace(/\b(?:une|an?)\s+(?:heure|hour)\b/g, "1 h");
  working = working.replace(
    /(?:<=?\s*|\b(?:(?:en\s+moins\s+de|moins\s+de|en|under|in|less\s+than|max(?:imum)?|alle)\s*)?)(?:(\d{1,2})\s*(?:heures?|hours?|h)(?:\s*([0-5]?\d)\s*(?:minutes?|mins?|mn|m)?)?|(\d{1,3})\s*(?:minutes?|mins?|mn|m))\b(?:\s+(?:max(?:imum)?|ou\s+moins|or\s+less|chrono)\b)?/g,
    (
      _match,
      hours: string | undefined,
      remainder: string | undefined,
      minutes: string | undefined,
    ) => {
      const total = Number(hours ?? 0) * 60 + Number(remainder ?? minutes ?? 0);
      if (total > 0) maxTotalMin = maxTotalMin === null ? total : Math.min(maxTotalMin, total);
      return " ";
    },
  );

  working = working.replace(
    /\b\d+(?:[.,]\d+)?\s*(?:kg|g|grammes?|kilos?|ml|cl|dl|l|litres?)\b(?:\s+d(?:e)?\b)?/g,
    " ",
  );
  for (const { re, flag } of DIET_PATTERNS) {
    working = working.replace(re, () => {
      dietFlags.add(flag);
      return " ";
    });
  }

  // Recognize whole aliases before "fraîche" in "crème fraîche" or "sucre" can become descriptors.
  const includeMap = new Map<string, { id: string; key: string; label: string }>();
  const terms = [...working.matchAll(/[a-z0-9]+/g)];
  const { matches } = matchCatalogIngredients(
    terms.map((term) => term[0]),
    catalog,
  );
  const fragments: string[] = [];
  const literalTerms: string[] = [];
  let from = 0;
  let excluding = false;
  for (const match of matches.sort((a, b) => a.startToken - b.startToken)) {
    const start = terms[match.startToken];
    const end = terms[match.endToken - 1];
    if (start === undefined || end === undefined) continue;
    const before = working.slice(from, start.index);
    const negation = before.match(
      /(?:\b(?:sans|pas\s+d(?:e|u|es)?|aucun[e]?|without|no|ilman)\s+|(?:^|\s)-)(?:(?:de|du|des|d|l|le|la|les|the)\s+)*$/,
    );
    const continued: boolean =
      excluding &&
      /^(?:\s*[,;]\s*(?:(?:ni|et|ou|and|or|nor|ja|tai)\s+)?|\s+(?:ni|et|ou|and|or|nor|ja|tai)\s+)(?:(?:de|du|des|d|l|le|la|les|the)\s+)*$/.test(
        before,
      );
    excluding = negation !== null || continued;
    if (excluding) {
      for (const id of match.candidateIds) {
        const entry = catalog.byId.get(id);
        if (entry !== undefined)
          excludeMap.set(id, { id, key: entry.key, label: entry.primaryName });
      }
      fragments.push(before.slice(0, negation?.index ?? 0));
    } else if (match.ambiguous && match.exact) {
      literalTerms.push(...match.matchedPhrase.split(" "));
      fragments.push(before);
    } else {
      if (!match.exact) continue;
      includeMap.set(match.ingredientId, {
        id: match.ingredientId,
        key: match.key,
        label: match.label,
      });
      fragments.push(before);
    }
    from = end.index + end[0].length;
  }
  fragments.push(working.slice(from));
  working = fragments.join(" ");

  for (const { re, vibe } of VIBE_PATTERNS) {
    working = working.replace(re, () => {
      vibes.add(vibe);
      return " ";
    });
  }

  for (const { re, course } of COURSE_PATTERNS) {
    working = working.replace(re, () => {
      courses.add(course);
      return " ";
    });
  }
  for (const { re, season } of SEASON_PATTERNS) {
    working = working.replace(re, () => {
      seasons.add(season);
      return " ";
    });
  }

  working = working.replace(QUICK_PATTERN, (matched) => {
    if (matched !== "easy") isQuick = true;
    return " ";
  });

  if (isQuick && maxTotalMin === null) {
    maxTotalMin = 30;
  }

  const allTokensForPhrase = working.match(/[\p{L}\p{N}]+/gu) ?? [];
  const { matches: ingMatches, unmatchedTokens: afterPhrase } = matchCatalogIngredients(
    allTokensForPhrase,
    catalog,
  );

  for (const m of ingMatches) {
    if (m.ambiguous) {
      afterPhrase.push(...m.matchedPhrase.split(" "));
      continue;
    }
    includeMap.set(m.ingredientId, { id: m.ingredientId, key: m.key, label: m.label });
  }
  for (const id of excludeMap.keys()) includeMap.delete(id);
  const residualTokens = [...afterPhrase, ...literalTerms].filter(
    (t) => t.length >= 2 && !STOPWORDS.has(t),
  );

  const hasStructuredConstraint =
    excludeMap.size > 0 ||
    dietFlags.size > 0 ||
    maxTotalMin !== null ||
    courses.size > 0 ||
    seasons.size > 0 ||
    vibes.size > 0;

  return {
    raw,
    normalized: (normBase.match(/[\p{L}\p{N}]+/gu) ?? []).join(" "),
    includeIngredients: [...includeMap.values()],
    excludeIngredients: [...excludeMap.values()],
    dietFlags: [...dietFlags],
    maxTotalMin,
    isQuick,
    courses: [...courses],
    seasons: [...seasons],
    vibes: [...vibes],
    residualTokens,
    hasStructuredConstraint,
  };
};

const GLUTEN_KEYS = new Set([
  "flour",
  "wheat_flour",
  "rye_flour",
  "seitan",
  "bulgur",
  "couscous",
  "shortcrust_pastry",
  "ladyfingers",
  "fusilli",
  "pasta",
  "spaghetti",
  "penne",
  "tagliatelle",
  "lasagna_sheets",
  "ramen_noodles",
  "bread",
  "puff_pastry",
  "tortilla",
  "soy_sauce",
]);

const MEAT_KEYS = new Set([
  "meat",
  "gelatin",
  "chicken_stock",
  "beef_stock",
  "chicken",
  "chicken_breast",
  "chicken_thigh",
  "beef",
  "ground_beef",
  "beef_stew",
  "pork",
  "bacon",
  "lardon",
  "sausage",
  "ham",
  "lamb",
  "duck",
  "turkey",
]);

const SEAFOOD_KEYS = new Set([
  "seafood",
  "rainbow_trout",
  "oyster_sauce",
  "fish",
  "salmon",
  "cod",
  "tuna",
  "canned_tuna",
  "fish_sauce",
  "shrimp",
  "prawn",
]);

const DAIRY_KEYS = new Set([
  "dairy",
  "sour_milk",
  "sour_cream",
  "skyr",
  "quark",
  "white_chocolate",
  "milk",
  "whole_milk",
  "cream",
  "heavy_cream",
  "creme_fraiche",
  "butter",
  "cheese",
  "parmesan",
  "mozzarella",
  "feta",
  "cheddar",
  "goat_cheese",
  "gruyere",
  "mascarpone",
  "yogurt",
  "greek_yogurt",
]);

const EXPENSIVE_KEYS = new Set([
  "salmon",
  "cod",
  "shrimp",
  "lamb",
  "beef_stew",
  "mascarpone",
  "halloumi",
  "goat_cheese",
  "chicken_breast",
]);

const ULTRA_BUDGET_KEYS = new Set([
  "egg",
  "pasta",
  "spaghetti",
  "penne",
  "rice",
  "rice_noodles",
  "ramen_noodles",
  "potato",
  "sweet_potato",
  "lentils",
  "red_lentil",
  "chickpeas",
  "chickpea",
  "black_bean",
  "pea",
  "tofu",
  "oats",
  "peanut_butter",
  "apple",
  "banana",
  "canned_tomatoes",
]);

const clamp01 = (value: number): number => Math.max(0, Math.min(1, Number(value.toFixed(3))));

export interface RecipeSearchInput {
  readonly title: string;
  readonly description: string | null;
  readonly cookMin: number | null;
  readonly totalMin: number | null;
  readonly ingredientCount: number;
  readonly unresolvedIngredientCount?: number | undefined;
  readonly tags: readonly string[];
  readonly directKeys: ReadonlySet<string>;
  readonly expandedKeys: ReadonlySet<string>;
}

export interface DerivedSearchSignals {
  readonly isVegetarian: boolean;
  readonly isVegan: boolean;
  readonly isDairyFree: boolean;
  readonly isGlutenFree: boolean;
  readonly courseTags: readonly string[];
  readonly seasonTags: readonly string[];
  readonly vibeTags: readonly string[];
  readonly vibeScores: VibeScores;
}

export const deriveRecipeSearchSignals = (input: RecipeSearchInput): DerivedSearchSignals => {
  const { directKeys, expandedKeys } = input;
  const unresolvedCount = input.unresolvedIngredientCount ?? 0;
  const allResolved =
    input.ingredientCount > 0 &&
    directKeys.size > 0 &&
    unresolvedCount === 0 &&
    ![
      "stock_cube",
      "pesto",
      "curry_paste",
      "shortcrust_pastry",
      "puff_pastry",
      "ladyfingers",
      "chocolate_chips",
      "taco_seasoning",
      "barbecue_sauce",
      "sausage",
      "chipolata",
      "sausage_meat",
    ].some((key) => directKeys.has(key));
  const hasAny = (keys: ReadonlySet<string>): boolean =>
    [...expandedKeys].some((key) => keys.has(key));

  const hasMeat = hasAny(MEAT_KEYS);
  const hasSeafood = hasAny(SEAFOOD_KEYS);
  const hasDairy = hasAny(DAIRY_KEYS) || directKeys.has("dark_chocolate");
  // Never assert free-from dietary flags with 0 ingredients or when any ingredient line is unresolved.
  const isVegetarian = allResolved && !hasMeat && !hasSeafood;
  const isDairyFree = allResolved && !hasDairy;
  const isVegan =
    allResolved &&
    isVegetarian &&
    isDairyFree &&
    !expandedKeys.has("egg") &&
    !expandedKeys.has("honey") &&
    !expandedKeys.has("mayonnaise");
  const isGlutenFree =
    allResolved && !hasAny(GLUTEN_KEYS) && !directKeys.has("noodles") && !directKeys.has("oats");

  const titleNorm = normalizeSearchText(input.title);
  const descNorm = normalizeSearchText(input.description ?? "");
  const normTags = input.tags.map(normalizeSearchText);
  const textNorm = normalizeSearchText(
    `${input.title} ${input.description ?? ""} ${input.tags.join(" ")}`,
  );

  const courses = new Set<string>();
  for (const tag of normTags) {
    if (tag === "dessert") courses.add("dessert");
    if (tag === "soupe" || tag === "soup") courses.add("soup");
    if (tag === "salade" || tag === "salad") courses.add("salad");
    if (tag === "apero" || tag === "entree" || tag === "appetizer") courses.add("appetizer");
    if (tag === "petit-dejeuner" || tag === "breakfast") courses.add("breakfast");
    if (tag === "plat" || tag === "main") courses.add("main");
  }
  if (/\b(?:soupe|veloute|soup|ramen|keitto)\b/.test(titleNorm)) courses.add("soup");
  if (/\b(?:salade|salad|salaatti)\b/.test(titleNorm)) courses.add("salad");
  if (/\b(?:guacamole|houmous|hummus)\b/.test(titleNorm)) courses.add("appetizer");
  if (
    /\b(?:mousse|gateau|tiramisu|creme brulee|fondant|compote|crumble|parfait|smoothie|mustikkapiirakka|kanelipulla|crepes|tarte aux pommes|cookies|brownie)\b/.test(
      titleNorm,
    )
  ) {
    courses.add("dessert");
  }
  if (courses.size === 0) courses.add("main");
  const courseTags = [...courses];

  const seasons = new Set<string>();
  for (const tag of normTags) {
    if (tag === "ete" || tag === "summer") seasons.add("summer");
    if (tag === "hiver" || tag === "winter") seasons.add("winter");
    if (tag === "automne" || tag === "autumn") seasons.add("autumn");
    if (tag === "printemps" || tag === "spring") seasons.add("spring");
  }
  if (/\b(?:ete|estival|summer|kesa)\b/.test(textNorm)) seasons.add("summer");
  if (/\b(?:hiver|hivernal|winter|talvinen)\b/.test(textNorm)) seasons.add("winter");
  if (/\b(?:automne|autumn)\b/.test(textNorm)) seasons.add("autumn");
  if (/\b(?:printemps|spring|kevat)\b/.test(textNorm)) seasons.add("spring");

  const dishFreshText = textNorm.replace(
    /\b(?:(?:epinards|basilic|persil|coriandre|aneth|menthe|gingembre|saumon|oignons?|tomates?|herbes?)\s+frais|fresh\s+(?:parsley|basil|cilantro|dill|mint|spinach|ginger|lime|lemon|mozzarella)|tuoretta\s+[a-z]+)\b/g,
    " ",
  );

  const cookMin = input.cookMin ?? 0;
  const totalMin = input.totalMin ?? 999;
  const isSalad = courseTags.includes("salad");
  const isSoup = courseTags.includes("soup");
  const isDessert = courseTags.includes("dessert");
  const isAppetizer = courseTags.includes("appetizer");
  const isWarm = cookMin >= 10 || isSoup;

  let spicy = 0;
  const strongChili =
    directKeys.has("red_chili") ||
    directKeys.has("jalapeno") ||
    directKeys.has("sriracha") ||
    directKeys.has("harissa") ||
    directKeys.has("curry_paste");
  if (strongChili) spicy += 0.52;
  else if (directKeys.has("chili_flakes") || directKeys.has("chili")) spicy += 0.22;
  const explicitSpicyRe =
    /\b(?:epice|epicee|piquant|spicy|fiery|tulinen|mausteinen|chili|sichuan|pad krapow|shakshuka|green curry)\b/;
  const aromaticCurryRe = /\b(?:curry|dahl|dal)\b/;
  if (explicitSpicyRe.test(titleNorm)) spicy += 0.42;
  else if (explicitSpicyRe.test(descNorm)) spicy += 0.24;
  else if (aromaticCurryRe.test(titleNorm)) spicy += 0.2;
  if (directKeys.has("curry_powder") || directKeys.has("garam_masala")) spicy += 0.2;
  if (directKeys.has("ginger") && (strongChili || directKeys.has("curry_powder"))) spicy += 0.06;
  if (/\b(?:doux|douce|mild)\b/.test(descNorm)) spicy -= 0.25;
  if (isAppetizer && cookMin === 0) spicy -= 0.25;
  spicy = clamp01(spicy);

  let warm = 0;
  if (!isSalad) {
    if (isSoup) warm = 1.0;
    else if (cookMin >= 25) warm = 0.85;
    else if (cookMin >= 10) warm = 0.65;
  }

  let comfort = 0;
  if (!isSalad && !(isAppetizer && cookMin === 0)) {
    if (isSoup) comfort += 0.55;
    if (
      /\b(?:gratin|lasagn|bourguignon|blanquette|risotto|carbonara|mac and cheese|dahl|dal|chili|ramen|tagine|crumble|mijote|braise|veloute|comfort|comforting|cozy|reconfort|lammittava|kermainen|laatikk|keitto|roti|bolognaise|butter chicken|tuscan)\b/.test(
        textNorm,
      )
    ) {
      comfort += 0.45;
    }
    if (
      isWarm &&
      (expandedKeys.has("cream") ||
        expandedKeys.has("heavy_cream") ||
        expandedKeys.has("creme_fraiche") ||
        expandedKeys.has("cheese") ||
        directKeys.has("coconut_milk") ||
        directKeys.has("butter"))
    ) {
      comfort += 0.22;
    }
    if (
      isWarm &&
      (expandedKeys.has("pasta") ||
        directKeys.has("rice") ||
        directKeys.has("potato") ||
        directKeys.has("sweet_potato") ||
        expandedKeys.has("legume"))
    ) {
      comfort += 0.18;
    }
    if (cookMin >= 25) comfort += 0.12;
    if (/\b(?:stir[\s-]*fry|pad krapow|wok|tacos|smoothie|parfait)\b/.test(textNorm)) {
      comfort -= 0.4;
    }
    if (isDessert && !/\b(?:crumble|compote|fondant)\b/.test(titleNorm)) comfort -= 0.35;
  }
  comfort = clamp01(comfort);

  let fresh = 0;
  const isHotHeavy =
    isSoup ||
    cookMin >= 30 ||
    directKeys.has("coconut_milk") ||
    directKeys.has("curry_powder") ||
    directKeys.has("curry_paste") ||
    expandedKeys.has("cream");
  if (!isHotHeavy) {
    if (isSalad) fresh += 0.6;
    if (
      cookMin === 0 &&
      (directKeys.has("tomato") ||
        directKeys.has("cherry_tomato") ||
        directKeys.has("cucumber") ||
        directKeys.has("avocado") ||
        directKeys.has("strawberry") ||
        directKeys.has("mango") ||
        directKeys.has("mint"))
    ) {
      fresh += 0.45;
    }
    if (
      /\b(?:frais|fraiche|fresh|raikas|crisp|estival|summer|salade|salad|salaatti|guacamole)\b/.test(
        dishFreshText,
      )
    ) {
      fresh += 0.3;
    }
    if (
      (directKeys.has("lemon") || directKeys.has("lime")) &&
      (directKeys.has("mint") ||
        directKeys.has("dill") ||
        directKeys.has("basil") ||
        directKeys.has("cucumber")) &&
      cookMin <= 20
    ) {
      fresh += 0.2;
    }
  }
  fresh = clamp01(fresh);

  let light = 0;
  const isHeavyDish =
    expandedKeys.has("cream") ||
    directKeys.has("coconut_milk") ||
    directKeys.has("puff_pastry") ||
    directKeys.has("bacon") ||
    directKeys.has("sausage") ||
    directKeys.has("ground_beef") ||
    directKeys.has("beef_stew") ||
    directKeys.has("lamb") ||
    (directKeys.has("butter") && directKeys.has("flour")) ||
    (expandedKeys.has("cheese") && expandedKeys.has("pasta")) ||
    directKeys.has("tortilla") ||
    directKeys.has("bread");
  if (!isHeavyDish) {
    if (isSalad) light += 0.55;
    if ((directKeys.has("cod") || directKeys.has("salmon")) && !expandedKeys.has("pasta")) {
      light += 0.45;
    }
    if (
      directKeys.has("quinoa") ||
      (directKeys.has("avocado") && (directKeys.has("cucumber") || directKeys.has("cherry_tomato")))
    ) {
      light += 0.35;
    }
    if (
      /\b(?:leger|legere|light|healthy|kevyt|raikas|power bowl|papillote|baked cod|salad|salade|salaatti|grilled)\b/.test(
        dishFreshText,
      )
    ) {
      light += 0.3;
    }
    if (directKeys.has("greek_yogurt") && directKeys.has("strawberry")) light += 0.35;
    if (directKeys.has("chicken_breast") && directKeys.has("zucchini") && totalMin <= 25) {
      light += 0.3;
    }
    if (isDessert && !directKeys.has("strawberry") && !directKeys.has("mango")) light -= 0.4;
    if (isAppetizer && !isSalad) light -= 0.2;
  }
  light = clamp01(light);

  let budget = 0;
  const hasExpensive = [...directKeys].some((k) => EXPENSIVE_KEYS.has(k));
  const ultraBudgetCount = [...directKeys].filter((k) => ULTRA_BUDGET_KEYS.has(k)).length;
  if (!hasExpensive && !hasSeafood) {
    if (!hasMeat && ultraBudgetCount >= 2) budget += 0.65;
    else if (!hasMeat && ultraBudgetCount >= 1) budget += 0.45;
    else if (
      hasMeat &&
      (directKeys.has("sausage") || directKeys.has("ground_beef") || directKeys.has("bacon"))
    ) {
      budget += 0.55;
    } else if (hasMeat) {
      budget += 0.25;
    }
    if (/\b(?:budget|economique|pas cher|edullinen|arkiruoka|arkiklassikko)\b/.test(textNorm)) {
      budget += 0.3;
    }
    if (input.ingredientCount <= 7 && totalMin <= 35) budget += 0.15;
    if (directKeys.has("pine_nut") || directKeys.has("fish_sauce")) budget -= 0.2;
  }
  budget = clamp01(budget);

  let creamy = 0;
  if (
    expandedKeys.has("cream") ||
    directKeys.has("heavy_cream") ||
    directKeys.has("creme_fraiche")
  ) {
    creamy += 0.85;
  }
  if (directKeys.has("coconut_milk")) creamy += 0.7;
  if (directKeys.has("tahini") || directKeys.has("greek_yogurt") || directKeys.has("avocado")) {
    creamy += 0.5;
  }
  if (/\b(?:cremeux|cremeuse|onctueux|veloute|creamy|kermainen|risotto)\b/.test(textNorm)) {
    creamy += 0.35;
  }
  creamy = clamp01(creamy);

  const vibeScores: VibeScores = { comfort, spicy, light, fresh, budget, warm, creamy };
  const vibeTags: string[] = [];
  for (const [key, score] of Object.entries(vibeScores)) {
    if (score >= 0.4) vibeTags.push(key);
  }

  return {
    isVegetarian,
    isVegan,
    isDairyFree,
    isGlutenFree,
    courseTags,
    seasonTags: [...seasons],
    vibeTags,
    vibeScores,
  };
};
