import type { Unit } from "../contracts/catalog";
import { MAX_RECIPE_QUANTITY, MIN_RECIPE_QUANTITY, type QTY_ORIGINS } from "../contracts/recipe";

type QtyOrigin = (typeof QTY_ORIGINS)[keyof typeof QTY_ORIGINS];

export interface ParsedIngredientLine {
  readonly rawText: string;
  readonly nameText: string;
  readonly note: string | null;
  readonly quantityMin: number | null;
  readonly quantityMax: number | null;
  readonly unitId: string | null;
  readonly unitRaw: string | null;
  readonly packSize: number | null;
  readonly packUnitId: string | null;
  readonly qtyOrigin: QtyOrigin;
  readonly optional: boolean;
}

interface AliasRule {
  readonly unitId: string;
  readonly normText: string;
  readonly lang: string;
  /** True when the alias is ambiguous outside its own language (e.g. FI `mm` = maustemitta, EN `c.`). */
  readonly strictLang: boolean;
  readonly isPackDimension: boolean;
}

export interface UnitAliasLookup {
  readonly rules: readonly AliasRule[];
  readonly packUnits: ReadonlySet<string>;
  readonly containerUnits: ReadonlySet<string>;
  readonly allowedIds?: ReadonlySet<string> | null | undefined;
}

export interface ParseIngredientOptions {
  readonly language?: string | undefined;
  readonly units?: readonly Unit[] | undefined;
  readonly unitLookup?: UnitAliasLookup | undefined;
}

const UNICODE_FRACTIONS: Readonly<Record<string, number>> = {
  "¼": 0.25,
  "½": 0.5,
  "¾": 0.75,
  "⅐": 1 / 7,
  "⅑": 1 / 9,
  "⅒": 0.1,
  "⅓": 1 / 3,
  "⅔": 2 / 3,
  "⅕": 0.2,
  "⅖": 0.4,
  "⅗": 0.6,
  "⅘": 0.8,
  "⅙": 1 / 6,
  "⅚": 5 / 6,
  "⅛": 0.125,
  "⅜": 0.375,
  "⅝": 0.625,
  "⅞": 0.875,
};

const UNICODE_FRACTION_CHARS = Object.keys(UNICODE_FRACTIONS).join("");

const roundDecimal4 = (value: number): number => Math.round(value * 10000) / 10000;

const normalizeUnitText = (text: string): string =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\s+/g, " ")
    .trim();

const PACK_DIMENSION_UNITS: ReadonlySet<string> = new Set([
  "mg",
  "g",
  "kg",
  "ml",
  "cl",
  "dl",
  "l",
  "oz",
  "lb",
  "fl_oz",
  "pint",
  "quart",
]);

const CONTAINER_UNITS: ReadonlySet<string> = new Set(["can", "packet", "piece", "bunch", "sheet"]);

/** Built-in canonical unit aliases (including FR/EN/FI plurals and inflected forms). */
const BUILTIN_UNIT_ALIASES: readonly {
  readonly unitId: string;
  readonly lang: string;
  readonly texts: readonly string[];
  readonly strictLang?: boolean;
}[] = [
  {
    unitId: "mg",
    lang: "und",
    texts: [
      "mg",
      "milligramme",
      "milligrammes",
      "milligram",
      "milligrams",
      "milligramma",
      "milligrammaa",
    ],
  },
  {
    unitId: "g",
    lang: "und",
    texts: ["g", "gr", "gr.", "gramme", "grammes", "gram", "grams", "gramma", "grammaa"],
  },
  {
    unitId: "kg",
    lang: "und",
    texts: [
      "kg",
      "kilo",
      "kilos",
      "kiloa",
      "kilogramme",
      "kilogrammes",
      "kilogram",
      "kilograms",
      "kilogramma",
      "kilogrammaa",
    ],
  },
  {
    unitId: "ml",
    lang: "und",
    texts: [
      "ml",
      "millilitre",
      "millilitres",
      "milliliter",
      "milliliters",
      "millilitra",
      "millilitraa",
    ],
  },
  {
    unitId: "cl",
    lang: "und",
    texts: [
      "cl",
      "centilitre",
      "centilitres",
      "centiliter",
      "centiliters",
      "senttilitra",
      "senttilitraa",
    ],
  },
  {
    unitId: "dl",
    lang: "und",
    texts: ["dl", "decilitre", "decilitres", "deciliter", "deciliters", "desilitra", "desilitraa"],
  },
  {
    unitId: "l",
    lang: "und",
    texts: ["l", "litre", "litres", "liter", "liters", "litra", "litraa"],
  },
  {
    unitId: "tbsp_metric",
    lang: "fr",
    texts: [
      "cuillere a soupe",
      "cuilleres a soupe",
      "cuilleree a soupe",
      "cuillerees a soupe",
      "c. a soupe",
      "c a soupe",
      "c. a s.",
      "c.a.s.",
      "c. a s",
      "c a s",
      "cas",
      "cs",
      "c.s.",
      "c.s",
    ],
  },
  {
    unitId: "tsp_metric",
    lang: "fr",
    texts: [
      "cuillere a cafe",
      "cuilleres a cafe",
      "cuilleree a cafe",
      "cuillerees a cafe",
      "c. a cafe",
      "c a cafe",
      "c. a c.",
      "c.a.c.",
      "c. a c",
      "c a c",
      "cac",
      "cc",
      "c.c.",
      "c.c",
    ],
  },
  {
    unitId: "tbsp",
    lang: "en",
    texts: ["tablespoon", "tablespoons", "tbsp", "tbsp.", "tbsps", "tbs", "tbs."],
  },
  {
    unitId: "tsp",
    lang: "en",
    texts: ["teaspoon", "teaspoons", "tsp", "tsp.", "tsps"],
  },
  {
    unitId: "cup",
    lang: "en",
    texts: ["cup", "cups", "tasse", "tasses", "kuppi", "kuppia"],
  },
  {
    unitId: "cup",
    lang: "en",
    texts: ["c."],
    strictLang: true,
  },
  {
    unitId: "fl_oz",
    lang: "en",
    texts: ["fluid ounce", "fluid ounces", "fl oz", "fl. oz.", "fl. oz"],
  },
  {
    unitId: "pint",
    lang: "en",
    texts: ["pint", "pints", "pt", "pt."],
  },
  {
    unitId: "quart",
    lang: "en",
    texts: ["quart", "quarts", "qt", "qt."],
  },
  {
    unitId: "oz",
    lang: "en",
    texts: ["ounce", "ounces", "oz", "oz.", "once", "onces"],
  },
  {
    unitId: "lb",
    lang: "en",
    texts: ["pound", "pounds", "lb", "lb.", "lbs", "lbs.", "livre", "livres"],
  },
  {
    unitId: "rkl",
    lang: "fi",
    texts: ["rkl", "ruokalusikka", "ruokalusikkaa", "ruokalusikallinen", "ruokalusikallista"],
  },
  {
    unitId: "tl",
    lang: "fi",
    texts: ["tl", "teelusikka", "teelusikkaa", "teelusikallinen", "teelusikallista"],
  },
  {
    unitId: "mm",
    lang: "fi",
    texts: ["maustemitta", "maustemittaa"],
  },
  {
    unitId: "mm",
    lang: "fi",
    texts: ["mm"],
    strictLang: true,
  },
  {
    unitId: "piece",
    lang: "und",
    texts: ["piece", "pieces", "pc", "pcs", "unite", "unites", "kpl", "kappale", "kappaletta"],
  },
  {
    unitId: "clove",
    lang: "und",
    texts: ["clove", "cloves", "gousse", "gousses", "kynsi", "kyntta", "kynnet"],
  },
  {
    unitId: "slice",
    lang: "und",
    texts: ["slice", "slices", "tranche", "tranches", "viipale", "viipaletta", "siivu", "siivua"],
  },
  { unitId: "can", lang: "fi", texts: ["prk"] },
  { unitId: "packet", lang: "fi", texts: ["pkt", "ps"], strictLang: true },
  {
    unitId: "can",
    lang: "und",
    texts: [
      "can",
      "cans",
      "tin",
      "tins",
      "boite",
      "boites",
      "conserve",
      "conserves",
      "tolkki",
      "tolkkia",
      "purkki",
      "purkkia",
    ],
  },
  {
    unitId: "bunch",
    lang: "und",
    texts: [
      "bunch",
      "bunches",
      "botte",
      "bottes",
      "bouquet",
      "bouquets",
      "nippu",
      "nippua",
      "puska",
      "puskaa",
    ],
  },
  {
    unitId: "sprig",
    lang: "und",
    texts: ["sprig", "sprigs", "brin", "brins", "branche", "branches", "oksa", "oksaa"],
  },
  {
    unitId: "leaf",
    lang: "und",
    texts: ["leaf", "leaves", "feuille", "feuilles", "lehti", "lehtea"],
  },
  {
    unitId: "sheet",
    lang: "und",
    texts: ["sheet", "sheets", "feuille de gelatine", "feuilles de gelatine", "levy", "levya"],
  },
  {
    unitId: "packet",
    lang: "und",
    texts: [
      "packet",
      "packets",
      "pack",
      "packs",
      "sachet",
      "sachets",
      "paquet",
      "paquets",
      "pussi",
      "pussia",
      "paketti",
      "pakettia",
    ],
  },
  {
    unitId: "pinch",
    lang: "und",
    texts: [
      "pinch",
      "pinches",
      "pincee",
      "pincees",
      "ripaus",
      "ripausta",
      "hyppysellinen",
      "hyppysellista",
    ],
  },
  {
    unitId: "dash",
    lang: "und",
    texts: [
      "dash",
      "dashes",
      "splash",
      "splashes",
      "trait",
      "traits",
      "filet",
      "filets",
      "loraus",
      "lorausta",
    ],
  },
  {
    unitId: "handful",
    lang: "und",
    texts: ["handful", "handfuls", "poignee", "poignees", "kourallinen", "kourallista"],
  },
  {
    unitId: "knob",
    lang: "und",
    texts: ["knob", "knobs", "noix", "noisette", "noisettes", "nokare", "nokaretta"],
  },
];

/**
 * Common non-canonical unit / container words across FR/EN/FI.
 * Kept in `unitRaw` (never mapped to a fake `unitId` or silently dropped).
 */
const UNKNOWN_UNIT_WORDS: ReadonlySet<string> = new Set([
  // French
  "verre",
  "verres",
  "bol",
  "bols",
  "bocal",
  "bocaux",
  "pot",
  "pots",
  "brique",
  "briques",
  "barquette",
  "barquettes",
  "louche",
  "louches",
  "tige",
  "tiges",
  "tete",
  "tetes",
  "rouleau",
  "rouleaux",
  "bouteille",
  "bouteilles",
  "goutte",
  "gouttes",
  "carre",
  "carres",
  "morceau",
  "morceaux",
  "rondelle",
  "rondelles",
  "zeste",
  "zestes",
  "baton",
  "batons",
  // English
  "glass",
  "glasses",
  "jar",
  "jars",
  "bottle",
  "bottles",
  "stick",
  "sticks",
  "head",
  "heads",
  "stalk",
  "stalks",
  "rib",
  "ribs",
  "bulb",
  "bulbs",
  "scoop",
  "scoops",
  "drop",
  "drops",
  "box",
  "boxes",
  "bag",
  "bags",
  "carton",
  "cartons",
  "tub",
  "tubs",
  "tube",
  "tubes",
  "roll",
  "rolls",
  "wedge",
  "wedges",
  "cube",
  "cubes",
  "chunk",
  "chunks",
  // Finnish
  "lasi",
  "lasia",
  "pullo",
  "pulloa",
  "ruukku",
  "ruukkua",
  "rasia",
  "rasiaa",
  "pala",
  "palaa",
  "varsi",
  "vartta",
  "tippa",
  "tippaa",
]);

/** Container words that can precede a parenthetical pack size like "1 bocal (400 g) de ...". */
const UNKNOWN_CONTAINER_WORDS: ReadonlySet<string> = new Set([
  "bocal",
  "bocaux",
  "pot",
  "pots",
  "brique",
  "briques",
  "barquette",
  "barquettes",
  "bouteille",
  "bouteilles",
  "jar",
  "jars",
  "bottle",
  "bottles",
  "box",
  "boxes",
  "bag",
  "bags",
  "carton",
  "cartons",
  "tub",
  "tubs",
  "tube",
  "tubes",
  "rasia",
  "rasiaa",
  "pullo",
  "pulloa",
]);

/** Words that look like "<noun> de <noun>" but are compound ingredient names, not units. */
const COMPOUND_HEAD_WORDS: ReadonlySet<string> = new Set([
  "pomme",
  "pommes",
  "huile",
  "lait",
  "beurre",
  "creme",
  "blanc",
  "blancs",
  "jaune",
  "jaunes",
  "filet",
  "filets",
  "pave",
  "paves",
  "cuisse",
  "cuisses",
  "aile",
  "ailes",
  "cote",
  "cotes",
  "poitrine",
  "jus",
  "vin",
  "vinaigre",
  "sauce",
  "pate",
  "farine",
  "sucre",
  "sel",
  "poivre",
  "fleur",
  "noix",
  "graine",
  "graines",
  "flocon",
  "flocons",
  "pousse",
  "pousses",
  "coeur",
  "coeurs",
]);

const addStrictRule = (unitId: string, normText: string): boolean =>
  (unitId === "mm" && normText === "mm") || (unitId === "cup" && normText === "c.");

export const buildUnitAliasLookup = (units?: readonly Unit[]): UnitAliasLookup => {
  const allowedIds = units === undefined ? null : new Set(units.map((unit) => unit.id));
  const seen = new Set<string>();
  const rules: AliasRule[] = [];

  const pushRule = (unitId: string, lang: string, rawText: string, strictLang: boolean): void => {
    if (allowedIds !== null && !allowedIds.has(unitId)) return;
    const normText = normalizeUnitText(rawText);
    if (normText === "") return;
    const dedupeKey = `${unitId}|${lang}|${normText}`;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    rules.push({
      unitId,
      normText,
      lang,
      strictLang,
      isPackDimension: PACK_DIMENSION_UNITS.has(unitId),
    });
  };

  if (units !== undefined) {
    for (const unit of units) {
      for (const alias of unit.aliases) {
        const norm = normalizeUnitText(alias.text);
        pushRule(unit.id, alias.lang, alias.text, addStrictRule(unit.id, norm));
      }
    }
  }

  for (const entry of BUILTIN_UNIT_ALIASES) {
    for (const text of entry.texts) {
      pushRule(entry.unitId, entry.lang, text, entry.strictLang ?? false);
    }
  }

  // Longest normalized alias first; prefer exact/non-strict on ties.
  rules.sort((a, b) => {
    if (b.normText.length !== a.normText.length) return b.normText.length - a.normText.length;
    if (a.strictLang !== b.strictLang) return a.strictLang ? 1 : -1;
    return a.unitId < b.unitId ? -1 : a.unitId > b.unitId ? 1 : 0;
  });

  const packUnits = new Set(
    allowedIds === null
      ? [...PACK_DIMENSION_UNITS]
      : [...PACK_DIMENSION_UNITS].filter((id) => allowedIds.has(id)),
  );
  const containerUnits = new Set(
    allowedIds === null
      ? [...CONTAINER_UNITS]
      : [...CONTAINER_UNITS].filter((id) => allowedIds.has(id)),
  );

  return { rules, packUnits, containerUnits, allowedIds };
};

const DEFAULT_UNIT_LOOKUP = buildUnitAliasLookup();

const WORD_NUMBERS: Readonly<Record<string, number>> = {
  // French
  un: 1,
  une: 1,
  deux: 2,
  trois: 3,
  quatre: 4,
  cinq: 5,
  six: 6,
  sept: 7,
  huit: 8,
  neuf: 9,
  dix: 10,
  douze: 12,
  demi: 0.5,
  demie: 0.5,
  quart: 0.25,
  // English
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  twelve: 12,
  half: 0.5,
  quarter: 0.25,
  // Finnish
  yksi: 1,
  yhden: 1,
  kaksi: 2,
  kolme: 3,
  nelja: 4,
  viisi: 5,
  kuusi: 6,
  seitseman: 7,
  kahdeksan: 8,
  yhdeksan: 9,
  kymmenen: 10,
  puoli: 0.5,
  puolitoista: 1.5,
  neljannes: 0.25,
};

const OPTIONAL_TOKEN_RE =
  /\b(facultatif|facultative|optionnel|optionnelle|optional|valinnainen)\b/iu;

const OPTIONAL_ONLY_RE =
  /^\s*(?:facultatif|facultative|optionnel|optionnelle|optional|valinnainen)\s*$/iu;

const APPROX_PREFIX_RE =
  /^(?:[≈~]|(?:environ|approx(?:imately)?|about|noin)\b\.?|(?:env|ca)\.|n\.(?=\s*\d)|heaping\b)\s*/iu;

const DRIZZLE_TARGET = /^(?:huile|jus|vinaigre|citron|eau|miel|cr[eè]me|sauce)\b/iu;

const QUALITATIVE_PREFIX_PATTERNS: readonly {
  readonly re: RegExp;
  readonly unitId: string | null;
  readonly unitRawFallback?: string | undefined;
}[] = [
  { re: /^(?:a\s+)?pinch\s+of\s+/iu, unitId: "pinch", unitRawFallback: "pinch" },
  { re: /^(?:a\s+)?dash\s+of\s+/iu, unitId: "dash", unitRawFallback: "dash" },
  { re: /^(?:a\s+)?splash\s+of\s+/iu, unitId: "dash", unitRawFallback: "splash" },
  { re: /^(?:a\s+)?drizzle\s+of\s+/iu, unitId: "dash", unitRawFallback: "drizzle" },
  {
    re: /^(?:une?\s+)?pinc[ée]e\s+(?:de\s+|d['’])/iu,
    unitId: "pinch",
    unitRawFallback: "pincée",
  },
  {
    re: /^quelques\s+pinc[ée]es\s+(?:de\s+|d['’])/iu,
    unitId: "pinch",
    unitRawFallback: "pincées",
  },
  {
    re: /^(?:un\s+)?(?:trait|soup[çc]on|filet)\s+(?:de\s+|d['’])/iu,
    unitId: "dash",
    unitRawFallback: "trait",
  },
  { re: /^(?:a\s+)?(?:little|bit\s+of|touch\s+of|sprinkle\s+of)\s+/iu, unitId: null },
  { re: /^(?:a\s+)?handful\s+of\s+/iu, unitId: "handful", unitRawFallback: "handful" },
  { re: /^(?:a\s+)?knob\s+of\s+/iu, unitId: "knob", unitRawFallback: "knob" },
  {
    re: /^(?:une\s+)?poign[ée]e\s+(?:de\s+|d['’])/iu,
    unitId: "handful",
    unitRawFallback: "poignée",
  },
  {
    re: /^(?:une\s+)?(?:noix|noisette)\s+de\s+(?=beurre\b)/iu,
    unitId: "knob",
    unitRawFallback: "noix",
  },
  { re: /^some\s+/iu, unitId: null },
  { re: /^un\s+peu\s+(?:de\s+|d['’])/iu, unitId: null },
  { re: /^quelques\s+/iu, unitId: null },
  { re: /^ripaus\s+/iu, unitId: "pinch", unitRawFallback: "ripaus" },
  { re: /^(?:hieman|vähän|vahan|muutama)\s+/iu, unitId: null },
];

const TRAILING_QUALITATIVE_RE =
  /(?:,?\s+(?:q\.?s\.?p?\.?|au\s+go[uû]t|selon\s+le\s+go[uû]t|[àa]\s+volont[ée]|to\s+taste|as\s+needed|maun\s+mukaan|tarpeen\s+mukaan))\s*$/iu;

const SEASONING_PAIR_RE = /^(?:sel|salt|suolaa?)\s*,\s*(?:poivre|pepper|pippuria?)$/iu;

const langPrefix = (language?: string): string | null => {
  if (language === undefined || language.trim() === "") return null;
  return language.trim().toLowerCase().split("-")[0] ?? null;
};

interface NumberMatch {
  readonly value: number;
  readonly rest: string;
}

const isDisallowedNumericSuffix = (after: string): boolean =>
  /^\s*(?:%|°\s*[cf]?|deg(?:rees?)?\b|cm\b)/iu.test(after);

const LARGE_DECIMAL_UNIT_AFTER_RE = /^\s*(?:kg|kilogram(?:me)?s?|l|lit(?:re|er)s?|dl)\b/iu;

/** Parses a single leading number (mixed unicode/slash fraction, thousands, decimal, or word number). */
const readNumber = (
  input: string,
  allowWordNumber: boolean,
  lang: string | null = null,
): NumberMatch | null => {
  const s = input.replace(/[\u00A0\u202F\u2009]/g, " ").trimStart();
  if (s === "") return null;

  // 1. Mixed unicode fraction: e.g. "1½", "1 ½", "2¼"
  const mixedUnicodeRe = new RegExp(`^(\\d+)\\s*([${UNICODE_FRACTION_CHARS}])`, "u");
  const mixedUnicode = mixedUnicodeRe.exec(s);
  if (mixedUnicode !== null) {
    const whole = Number(mixedUnicode[1]);
    const fracChar = mixedUnicode[2] ?? "";
    const frac = UNICODE_FRACTIONS[fracChar];
    if (frac !== undefined) {
      const rest = s.slice(mixedUnicode[0].length);
      if (isDisallowedNumericSuffix(rest)) return null;
      return { value: roundDecimal4(whole + frac), rest };
    }
  }

  // 2. Standalone unicode fraction: e.g. "½", "¾"
  const firstChar = s[0] ?? "";
  const standaloneFrac = UNICODE_FRACTIONS[firstChar];
  if (standaloneFrac !== undefined) {
    const rest = s.slice(firstChar.length);
    if (isDisallowedNumericSuffix(rest)) return null;
    return { value: roundDecimal4(standaloneFrac), rest };
  }

  // 3. Mixed slash fraction: e.g. "1 1/2"
  const mixedSlash = /^(\d+)(?:\s+(?:(?:and|et|ja)\s+)?|-)(\d+)\s*[/⁄]\s*(\d+)/iu.exec(s);
  if (mixedSlash !== null) {
    const whole = Number(mixedSlash[1]);
    const num = Number(mixedSlash[2]);
    const den = Number(mixedSlash[3]);
    if (den <= 0 || !Number.isFinite(den)) return null;
    const rest = s.slice(mixedSlash[0].length);
    if (isDisallowedNumericSuffix(rest)) return null;
    return { value: roundDecimal4(whole + num / den), rest };
  }

  // 4. Simple slash fraction: e.g. "3/4", "1/2"
  const simpleSlash = /^(\d+)\s*[/⁄]\s*(\d+)/u.exec(s);
  if (simpleSlash !== null) {
    const num = Number(simpleSlash[1]);
    const den = Number(simpleSlash[2]);
    if (den <= 0 || !Number.isFinite(den)) return null;
    const rest = s.slice(simpleSlash[0].length);
    if (isDisallowedNumericSuffix(rest)) return null;
    return { value: roundDecimal4(num / den), rest };
  }

  const groupedDecimal = /^([1-9]\d{0,2}(?:\.\d{3})+,\d+)/.exec(s);
  if (groupedDecimal !== null) {
    const rest = s.slice(groupedDecimal[0].length);
    if (isDisallowedNumericSuffix(rest)) return null;
    return {
      value: roundDecimal4(Number(groupedDecimal[0].replaceAll(".", "").replace(",", "."))),
      rest,
    };
  }

  // 5a. Space-grouped thousands (French / SI): e.g. "1 000 g de farine", "1 250,5 g"
  const spaceThousands = /^([1-9]\d{0,2}(?: \d{3})+(?:[.,]\d+)?)(?!\d)/.exec(s);
  if (spaceThousands !== null) {
    const rawNum = spaceThousands[1] ?? "";
    const rest = s.slice(rawNum.length);
    if (!isDisallowedNumericSuffix(rest)) {
      const value = Number(rawNum.replace(/ /g, "").replace(",", "."));
      if (Number.isFinite(value) && value > 0) {
        return { value: roundDecimal4(value), rest };
      }
    }
  }

  // 5b. Comma-grouped thousands (English): e.g. "1,000 g sugar", "1,500 ml", "1,000.5 g".
  // Keeps French/Finnish decimals like "1,5 kg" (not 3 digits) or "1,250 kg" (large decimal unit in fr/fi).
  const commaThousands = /^([1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?)(?!\d)/.exec(s);
  if (commaThousands !== null) {
    const rawNum = commaThousands[1] ?? "";
    const rest = s.slice(rawNum.length);
    const hasDot = rawNum.includes(".");
    const commaCount = (rawNum.match(/,/g) ?? []).length;
    const isFrOrFiLargeDecimal =
      !hasDot &&
      commaCount === 1 &&
      (lang === "fr" || lang === "fi") &&
      LARGE_DECIMAL_UNIT_AFTER_RE.test(rest);
    if (!isFrOrFiLargeDecimal && !isDisallowedNumericSuffix(rest)) {
      const value = Number(rawNum.replace(/,/g, ""));
      if (Number.isFinite(value) && value > 0) {
        return { value: roundDecimal4(value), rest };
      }
    }
  }

  // 5c. Decimal or integer: e.g. "1,5", "1.5", "200"
  const decimal = /^(\d+(?:[.,]\d+)?|[.,]\d+)/.exec(s);
  if (decimal !== null) {
    const rawNum = decimal[1] ?? "";
    const rest = s.slice(rawNum.length);
    // Reject if immediately followed by % or °C or cm or another letter that isn't a unit boundary
    if (isDisallowedNumericSuffix(rest)) return null;
    const value = Number(rawNum.replace(",", "."));
    if (Number.isFinite(value) && value > 0) {
      return { value: roundDecimal4(value), rest };
    }
  }

  if (!allowWordNumber) return null;

  // 6. Compound spoken fractions: "un demi", "une demie", "a half", "half a", "half an", "un quart", "a quarter"
  if (/^half[- ]and[- ]half\b/iu.test(s)) return null;
  const article =
    /^(an?)\s+(?=(?:quart|ounce|pound|cup|tablespoon|teaspoon|can|packet|clove|bunch|sprig)\b)/iu.exec(
      s,
    );
  if (article !== null) return { value: 1, rest: s.slice(article[0].length) };
  const compoundWord =
    /^(?:(?:un|une)\s+demi(?:e)?(?:-|\s+)|half(?:\s+(?:a|an))?(?:\s+|-)|a\s+half(?:\s+|-)|(?:un\s+quart|(?:a\s+)?quarter)(?:\s+of\s+(?:an?\s+)?|\s+de\s+|\s+d['’]|\s+))/iu.exec(
      s,
    );
  if (compoundWord !== null) {
    const matched = normalizeUnitText(compoundWord[0]);
    const value = matched.includes("quart") ? 0.25 : 0.5;
    return { value, rest: s.slice(compoundWord[0].length) };
  }

  // 7. Single spoken word number: e.g. "un", "une", "deux", "demi-", "one", "kaksi", "puoli", "puolitoista"
  const wordMatch = /^([\p{L}]+)(?=[\s-]|$)/u.exec(s);
  if (wordMatch !== null) {
    const rawWord = wordMatch[1] ?? "";
    const normWord = normalizeUnitText(rawWord);
    const val = WORD_NUMBERS[normWord];
    if (typeof val === "number") {
      let rest = s.slice(rawWord.length);
      if (rest.startsWith("-") && (normWord === "demi" || normWord === "demie")) {
        rest = rest.slice(1);
      }
      return { value: val, rest };
    }
  }

  return null;
};

const parseLeadingNumber = (
  input: string,
  allowWordNumber: boolean,
  lang: string | null,
): NumberMatch | null => {
  const match = readNumber(input, allowWordNumber, lang);
  if (match === null) return null;
  const half =
    allowWordNumber && Number.isInteger(match.value)
      ? /^\s+(?:and\s+(?:a\s+)?half|et\s+demie?)\b/iu.exec(match.rest)
      : null;
  const value = half ? match.value + 0.5 : match.value;
  if (!Number.isFinite(value) || value < MIN_RECIPE_QUANTITY || value > MAX_RECIPE_QUANTITY)
    return null;
  return { value, rest: half ? match.rest.slice(half[0].length) : match.rest };
};

interface RangeMatch {
  readonly min: number;
  readonly max: number | null;
  readonly rest: string;
}

const RANGE_CONNECTOR = /^\s*(?:[-–—]|(?:[àa]|ou|to|or|tai)(?=\s))\s*/iu;

const parseLeadingQuantityRange = (
  input: string,
  lang: string | null,
  lookup: UnitAliasLookup,
): RangeMatch | null => {
  const first = parseLeadingNumber(input, true, lang);
  if (first === null) return null;

  const single = { min: first.value, max: null, rest: first.rest };
  const repeatedUnit =
    RANGE_CONNECTOR.test(first.rest) || !/[-–—]|\s(?:à|to|or|ou|tai)\s/iu.test(first.rest)
      ? null
      : matchLeadingCanonicalUnit(first.rest, lookup, lang);
  const rest = repeatedUnit?.rest ?? first.rest;
  const connector = RANGE_CONNECTOR.exec(rest);
  if (connector === null) return single;
  const second = parseLeadingNumber(rest.slice(connector[0].length), true, lang);
  if (second === null) return single;
  if (
    repeatedUnit !== null &&
    matchLeadingCanonicalUnit(second.rest, lookup, lang)?.unitId !== repeatedUnit.unitId
  )
    return single;
  const min = Math.min(first.value, second.value);
  const max = Math.max(first.value, second.value);
  return { min, max: max === min ? null : max, rest: second.rest };
};

interface UnitMatch {
  readonly unitId: string;
  readonly matchedRaw: string;
  readonly rest: string;
}

const isUnitBoundary = (nextChar: string | undefined): boolean => {
  if (nextChar === undefined) return true;
  return !/\p{L}/u.test(nextChar);
};

/**
 * Matches the longest canonical unit alias at the start of `input`.
 * Preserves exact slice lengths by matching normalized text carefully against the original string.
 */
const matchLeadingCanonicalUnit = (
  input: string,
  lookup: UnitAliasLookup,
  lang: string | null,
  onlyPackDimension = false,
): UnitMatch | null => {
  const leadingSpaces = input.length - input.trimStart().length;
  const trimmed = input.slice(leadingSpaces);
  if (trimmed === "") return null;

  // Build normalized string with character index mapping back to `trimmed`
  const normChars: string[] = [];
  const origEnds: number[] = [];
  let prevSpace = false;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === undefined) break;
    if (/\s/.test(ch)) {
      if (!prevSpace && normChars.length > 0) {
        normChars.push(" ");
        origEnds.push(i + 1);
        prevSpace = true;
      }
      continue;
    }
    prevSpace = false;
    const base = ch
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "");
    for (const bch of base) {
      normChars.push(bch);
      origEnds.push(i + 1);
    }
  }
  const normInput = normChars.join("");

  // Prefer language-matching rules on equal length
  let best: { rule: AliasRule; origEnd: number; langScore: number } | null = null;

  for (const rule of lookup.rules) {
    if (onlyPackDimension && !rule.isPackDimension) continue;
    if (rule.strictLang && rule.lang !== lang) continue;
    if (!normInput.startsWith(rule.normText)) continue;

    const endNormIdx = rule.normText.length;
    const origEnd = origEnds[endNormIdx - 1];
    if (origEnd === undefined) continue;

    // Consume an optional trailing period for abbreviated units if not already part of the alias
    let finalEnd = origEnd;
    if (
      !rule.normText.endsWith(".") &&
      trimmed[finalEnd] === "." &&
      isUnitBoundary(trimmed[finalEnd + 1])
    ) {
      finalEnd += 1;
    }

    if (!isUnitBoundary(trimmed[finalEnd])) continue;

    const langScore = lang !== null && rule.lang === lang ? 2 : rule.lang === "und" ? 1 : 0;

    if (
      best === null ||
      rule.normText.length > best.rule.normText.length ||
      (rule.normText.length === best.rule.normText.length && langScore > best.langScore)
    ) {
      best = { rule, origEnd: finalEnd, langScore };
    }
  }

  if (best === null) return null;
  const rest = trimmed.slice(best.origEnd);
  const alias = best.rule.normText;
  if (/^filets?$/.test(alias) && !DRIZZLE_TARGET.test(stripSingleConnector(rest))) return null;
  if (/^(?:noix|noisettes?)$/.test(alias) && !/^beurre\b/iu.test(stripSingleConnector(rest)))
    return null;
  if (alias === "l" && /^['’]/.test(rest)) return null;
  return {
    unitId: best.rule.unitId,
    matchedRaw: trimmed.slice(0, best.origEnd),
    rest:
      best.rule.unitId === "sheet" && alias.endsWith("de gelatine")
        ? trimmed.slice(trimmed.lastIndexOf(" ", best.origEnd - 1) + 1)
        : rest,
  };
};

interface UnknownUnitMatch {
  readonly unitRaw: string;
  readonly rest: string;
}

/** Matches a recognized non-canonical unit word like "verre", "bocal", "barquette", "stick". */
const matchLeadingUnknownUnit = (input: string): UnknownUnitMatch | null => {
  const trimmed = input.trimStart();
  const word = /^([\p{L}]+)(?=[\s.,;)]|$)/u.exec(trimmed);
  if (word === null) return null;
  const rawWord = word[1] ?? "";
  const normWord = normalizeUnitText(rawWord);
  if (COMPOUND_HEAD_WORDS.has(normWord)) return null;
  if (!UNKNOWN_UNIT_WORDS.has(normWord)) return null;
  const rest = trimmed.slice(rawWord.length);
  // Require something after the unknown unit word so "1 verre" alone isn't left nameless
  if (rest.trim() === "") return null;
  return { unitRaw: rawWord, rest };
};

const CONNECTOR_RE = /^\s*(?:(?:de\s+l|d)['’]|(?:de\s+la|des|du|de|of)\s+)/iu;

const stripSingleConnector = (input: string): string => {
  const m = CONNECTOR_RE.exec(input);
  return m === null ? input.trimStart() : input.slice(m[0].length).trimStart();
};

const stripTrailingConnector = (input: string): string => input.replace(/\s+$/, "");

interface PackResult {
  readonly packSize: number;
  readonly packUnitId: string;
  readonly rest: string;
}

const parsePackMeasure = (
  input: string,
  lookup: UnitAliasLookup,
  lang: string | null,
): PackResult | null => {
  const num = parseLeadingNumber(input, false, lang);
  if (num === null) return null;
  const unit = matchLeadingCanonicalUnit(num.rest.replace(/^-(?=\p{L})/u, ""), lookup, lang, true);
  if (unit === null) return null;
  return { packSize: num.value, packUnitId: unit.unitId, rest: unit.rest };
};

const parsePack = (
  input: string,
  lookup: UnitAliasLookup,
  lang: string | null,
): PackResult | null => {
  const parenthetical = /^\s*\(([^()]+)\)\s*/.exec(input);
  if (parenthetical === null) return parsePackMeasure(input, lookup, lang);
  const pack = parsePackMeasure(parenthetical[1] ?? "", lookup, lang);
  if (pack === null || pack.rest.trim() !== "") return null;
  return { ...pack, rest: input.slice(parenthetical[0].length) };
};

const readUnit = (input: string, lookup: UnitAliasLookup, lang: string | null) => {
  const known = matchLeadingCanonicalUnit(input, lookup, lang);
  if (known !== null) return { unitId: known.unitId, unitRaw: null, rest: known.rest };
  const unknown = matchLeadingUnknownUnit(input);
  if (unknown !== null) return { unitId: null, unitRaw: unknown.unitRaw, rest: unknown.rest };
  return null;
};

const cleanNoteSegment = (
  raw: string,
): { readonly text: string | null; readonly optional: boolean } => {
  let optional = OPTIONAL_TOKEN_RE.test(raw);
  if (OPTIONAL_ONLY_RE.test(raw)) {
    return { text: null, optional: true };
  }
  let cleaned = raw
    .replace(
      /(?:^|,\s*|\s*-\s*|\s+)(?:facultatif|facultative|optionnel|optionnelle|optional|valinnainen)(?:\s*,|\s*$)/giu,
      " ",
    )
    .replace(/^[\s,;:-]+|[\s,;:-]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned === "") {
    cleaned = "";
  }
  if (OPTIONAL_ONLY_RE.test(cleaned)) {
    optional = true;
    cleaned = "";
  }
  return { text: cleaned === "" ? null : cleaned, optional };
};

const isContainerUnit = (
  unitId: string | null,
  unitRaw: string | null,
  lookup: UnitAliasLookup,
): boolean => {
  if (unitId !== null && lookup.containerUnits.has(unitId)) return true;
  if (unitRaw !== null && UNKNOWN_CONTAINER_WORDS.has(normalizeUnitText(unitRaw))) return true;
  return false;
};

/** Removes template residue from recipe plugins: "((Note 1))", "(, diced)", "Œuf(s)". */
const cleanIngredientMarkup = (line: string): string =>
  line
    .replace(/\(\s*(\([^()]*\))\s*\)/g, "$1")
    .replace(/\(\s*,\s*/g, "(")
    .replace(/(\p{L})\((?:s|x|es)\)/gu, "$1");

/**
 * Parses a single raw ingredient line in French, English, or Finnish into structured fields.
 * Never throws on malformed lines; preserves `rawText` verbatim (trimmed).
 */
export const parseIngredientLine = (
  rawLine: string,
  options: ParseIngredientOptions = {},
): ParsedIngredientLine => {
  const rawText = rawLine.trim();
  if (rawText === "") {
    return {
      rawText: "",
      nameText: "",
      note: null,
      quantityMin: null,
      quantityMax: null,
      unitId: null,
      unitRaw: null,
      packSize: null,
      packUnitId: null,
      qtyOrigin: "unspecified",
      optional: false,
    };
  }

  const lookup =
    options.unitLookup ??
    (options.units !== undefined ? buildUnitAliasLookup(options.units) : DEFAULT_UNIT_LOOKUP);
  const lang = langPrefix(options.language);

  let work = cleanIngredientMarkup(rawText)
    .replace(/[\u00A0\u202F\u2009]/g, " ")
    .replace(/^(?:[-–—]\s+|[•*·]\s*)/, "")
    .replace(/\s+/g, " ")
    .trim();

  let optional = false;
  const noteParts: string[] = [];

  let quantityMin: number | null = null;
  let quantityMax: number | null = null;
  let unitId: string | null = null;
  let unitRaw: string | null = null;
  let packSize: number | null = null;
  let packUnitId: string | null = null;
  let qtyOrigin: QtyOrigin = "unspecified";

  // Check approximate prefix before quantity
  let estimated = false;
  const approxMatch = APPROX_PREFIX_RE.exec(work);
  if (approxMatch !== null) {
    estimated = true;
    work = work.slice(approxMatch[0].length).trimStart();
  }

  // Check qualitative leading phrases ("a pinch of salt", "une pincée de sel", "un peu de sel", "ripaus suolaa")
  let matchedQualitativePrefix = false;
  for (const pattern of QUALITATIVE_PREFIX_PATTERNS) {
    const m = pattern.re.exec(work);
    if (m !== null) {
      if (/filet/iu.test(m[0]) && !DRIZZLE_TARGET.test(work.slice(m[0].length))) continue;
      matchedQualitativePrefix = true;
      if (pattern.unitId !== null) {
        const unitAllowed =
          lookup.allowedIds === undefined ||
          lookup.allowedIds === null ||
          lookup.allowedIds.has(pattern.unitId);
        if (unitAllowed) {
          unitId = pattern.unitId;
        } else if (pattern.unitRawFallback !== undefined) {
          unitRaw = pattern.unitRawFallback;
        }
      }
      work = work.slice(m[0].length).trimStart();
      break;
    }
  }

  // Parse leading quantity / range unless we matched a qualitative prefix
  if (!matchedQualitativePrefix) {
    // A measure at the end of a labelled line belongs to the food, unlike a cut size in a note.
    const trailing =
      /^([\p{L}][\p{L}'’ -]*?)(?:\s*:\s*|\s+[–—-]\s+|\s+)(\d+(?:[.,]\d+)?\s*(?:mg|g|kg|ml|cl|dl|l|oz|lb))$/iu.exec(
        work,
      );
    if (
      trailing?.[1] &&
      trailing[2] &&
      !parseLeadingNumber(work, false, lang) &&
      !/\b(?:de|of|ou|or|tai|about|environ|noin|pour|for)$/iu.test(trailing[1])
    ) {
      work = `${trailing[2]} ${trailing[1]}`;
    }
    // A following container distinguishes "2 400 g cans" from "2 400 g flour".
    const count = /^(\d{1,3})\s+(?=\d)/.exec(work);
    if (count !== null) {
      const afterCount = work.slice(count[0].length);
      const size = parsePackMeasure(afterCount, lookup, lang);
      const container = size === null ? null : readUnit(size.rest, lookup, lang);
      if (container !== null && isContainerUnit(container.unitId, container.unitRaw, lookup)) {
        work = `${count[1]} × ${afterCount}`;
      }
    }

    const range = parseLeadingQuantityRange(work, lang, lookup);
    if (range !== null) {
      quantityMin = range.min;
      quantityMax = range.max;
      qtyOrigin = estimated ? "estimated" : "source";
      work = range.rest;

      const multiplier = /^\s*[×x*]\s*/i.exec(work);
      const leadingPack = parsePack(work.slice(multiplier?.[0].length ?? 0), lookup, lang);
      if (leadingPack !== null) {
        const container = readUnit(leadingPack.rest, lookup, lang);
        if (container !== null && isContainerUnit(container.unitId, container.unitRaw, lookup)) {
          unitId = container.unitId;
          unitRaw = container.unitRaw;
          packSize = leadingPack.packSize;
          packUnitId = leadingPack.packUnitId;
          work = stripSingleConnector(container.rest);
        } else if (multiplier !== null) {
          packSize = leadingPack.packSize;
          packUnitId = leadingPack.packUnitId;
          work = stripSingleConnector(leadingPack.rest);
        }
      }

      if (packSize === null) {
        const qualifier =
          /^(?:(?:lightly|firmly|loosely) packed|heaped|level|belles?|grandes?)\s+/iu.exec(
            work.trimStart(),
          );
        const qualified = qualifier
          ? readUnit(work.trimStart().slice(qualifier[0].length), lookup, lang)
          : null;
        if (qualified && qualifier) noteParts.push(qualifier[0].trim());
        const unit = qualified ?? readUnit(work, lookup, lang);
        if (unit !== null) {
          unitId = unit.unitId;
          unitRaw = unit.unitRaw;
          work = unit.rest;
          if (isContainerUnit(unitId, unitRaw, lookup)) {
            const pack = parsePack(
              work.replace(/^\s*(?:de\s+|d['’]|of\s+|[àa]\s+)/iu, ""),
              lookup,
              lang,
            );
            if (pack !== null) {
              packSize = pack.packSize;
              packUnitId = pack.packUnitId;
              work = pack.rest;
            }
          }
          work = stripSingleConnector(work);
        }
      }
    }
  }

  if (unitId !== null && lookup.packUnits.has(unitId)) {
    if (lang === "fi") work = work.replace(/^:n\s+(?:pala\s+)?/iu, "");
    const alternate = /^\s*\/\s*(?=\d)/u.exec(work);
    if (alternate !== null) {
      const second = parsePackMeasure(work.slice(alternate[0].length), lookup, lang);
      if (second !== null && second.rest.trim() !== "") {
        noteParts.push(work.slice(alternate[0].length, work.length - second.rest.length).trim());
        work = second.rest;
      }
    }
  }
  const parenRe = /\(((?:[^()]|\([^()]*\))*)\)/g;
  const remainingWithoutParens = work.replace(parenRe, (_full, inner: string) => {
    const trimmedInner = inner.trim();
    if (trimmedInner === "") return "";

    // Check if parenthetical is a trailing pack size on a container unit: e.g. "2 boîtes de tomates pelées (400 g)"
    if (packSize === null && isContainerUnit(unitId, unitRaw, lookup)) {
      const pack = parsePackMeasure(trimmedInner, lookup, lang);
      if (pack !== null && pack.rest.trim() === "") {
        packSize = pack.packSize;
        packUnitId = pack.packUnitId;
        return "";
      }
    }

    const cleaned = cleanNoteSegment(trimmedInner);
    if (cleaned.optional) optional = true;
    if (cleaned.text !== null) noteParts.push(cleaned.text);
    return "";
  });

  work = remainingWithoutParens.replace(/\s+/g, " ").trim();
  if (unitId !== null || unitRaw !== null) work = stripSingleConnector(work);
  work = work.replace(TRAILING_QUALITATIVE_RE, "").trim();

  // Split preparation note after comma (except fixed seasoning pairs like "sel, poivre")
  if (!SEASONING_PAIR_RE.test(work)) {
    const modifiers = /^((?:boneless|skinless),\s*(?:skinless|boneless))\s+(?=\p{L})/iu.exec(work);
    if (modifiers !== null) {
      noteParts.push(modifiers[0].trim());
      work = work.slice(modifiers[0].length);
    }
    const commaIdx = work.search(/(?<!\d),|,(?!\d)/u);
    if (commaIdx > 0) {
      const head = work.slice(0, commaIdx).trim();
      const tail = work.slice(commaIdx + 1).trim();
      if (head !== "" && tail !== "") {
        work = head;
        const cleaned = cleanNoteSegment(tail);
        if (cleaned.optional) optional = true;
        if (cleaned.text !== null) noteParts.push(cleaned.text);
      }
    }
  }

  // Detect standalone optional keyword at the end of nameText (e.g. "piment facultatif")
  const trailingOptional =
    /\s+(?:facultatif|facultative|optionnel|optionnelle|optional|valinnainen)$/iu.exec(work);
  if (trailingOptional !== null) {
    optional = true;
    work = work.slice(0, trailingOptional.index).trim();
  }

  if (
    quantityMin !== null &&
    unitId === null &&
    unitRaw === null &&
    (lookup.allowedIds == null || lookup.allowedIds.has("clove"))
  ) {
    const garlic =
      /^garlic\s+cloves?(?:\s+((?:finely )?(?:crushed|minced|chopped|sliced|grated|peeled)))?$/iu.exec(
        work,
      );
    const finnish =
      /^valkosipulin?\s*kyn(?:si|ttä|tta|net)(?:\s+((?:hienonnettuna|murskattuna|silputtuna)))?$/iu.exec(
        work,
      );
    if (garlic || finnish) {
      unitId = "clove";
      const prep = garlic?.[1] ?? finnish?.[1];
      if (prep) noteParts.push(prep);
      work = finnish ? "valkosipuli" : work.slice(0, "garlic".length);
    }
  }

  const nameText = stripTrailingConnector(work)
    .replace(/^[,;:\s]+|[,;:\s]+$/g, "")
    .trim();

  const note = noteParts.length > 0 ? noteParts.join(", ") : null;

  return {
    rawText,
    nameText: nameText === "" ? rawText : nameText,
    note,
    quantityMin,
    quantityMax,
    unitId,
    unitRaw,
    packSize,
    packUnitId,
    qtyOrigin,
    optional,
  };
};
