import { CAPTURE_REASON_CODES, type CaptureReasonCode } from "../contracts/capture";
import { scrubCaptureText } from "./scrubber";

type SufficiencyLevel = "strong" | "ambiguous" | "weak";
type SufficiencySource = "user_direct" | "remote_page";

export interface SufficiencyInput {
  readonly texts: readonly string[];
  readonly hasStructuredRecipe?: boolean;
  readonly source?: SufficiencySource;
  readonly hasUserText?: boolean;
  readonly hasTranscript?: boolean;
}

interface SufficiencySignals {
  readonly ingredientLikeLines: number;
  readonly methodCueCount: number;
  readonly hasSectionHeading: boolean;
  readonly charCount: number;
  readonly isLoginWall: boolean;
}

export interface SufficiencyResult {
  readonly level: SufficiencyLevel;
  readonly reasonCode: CaptureReasonCode | null;
  readonly cleanedText: string;
  readonly signals: SufficiencySignals;
}

const LOGIN_WALL_PATTERNS: readonly RegExp[] = [
  /\blog\s*in\s+to\s+(?:instagram|facebook|tiktok|view|continue)\b/i,
  /\bsign\s*in\s+to\s+(?:continue|view)\b/i,
  /\bconnectez[- ]vous\b/i,
  /\bcr[ée]ez\s+un\s+compte\b/i,
  /\bcreate\s+an\s+account\b/i,
  /\bthis\s+account\s+is\s+private\b/i,
  /\bce\s+compte\s+est\s+priv[ée](?!\p{L})/iu,
  /\bverify\s+you\s+are\s+human\b/i,
  /\benable\s+javascript\b/i,
  /\baccess\s+denied\b/i,
];

const PROMO_LINE_PATTERNS: readonly RegExp[] = [
  /\blink\s+in\s+(?:my\s+|the\s+)?bio\b/i,
  /\blien\s+(?:en|dans\s+(?:ma|la))\s+bio\b/i,
  /\b(?:la\s+)?recette(?:\s+compl[èe]te)?\b[^.!?\n]{0,40}\b(?:en|dans\s+(?:ma|la))\s+bio\b/iu,
  /\b(?:full\s+)?recipe\b[^.!?\n]{0,40}\bin\s+(?:my\s+|the\s+)?bio\b/iu,
  /\bcomment(?:e|ez)?\s+["'«]?[a-zÀ-ÿ]+["'»]?\b/iu,
  /\b(?:follow|abonne[- ]toi|abonnez[- ]vous|suivez[- ]moi|suis[- ]moi)\b/iu,
  /\b(?:save|enregistre|enregistrez)\s+(?:this|ce|cette)\b/iu,
  /\bdm\s+me\b/i,
];

const INLINE_PROMO_RE =
  /\b(?:(?:(?:la\s+)?recette(?:\s+compl[èe]te)?(?:\s+est)?|lien)\s+(?:en|dans\s+(?:ma|la))|(?:(?:full\s+)?recipe(?:\s+is)?|link)\s+in(?:\s+(?:my|the))?)\s+bio\b[.!?]*/giu;

const ENGAGEMENT_RE =
  /^[\d.,\s]+[km]?\s*(?:likes?|mentions?\s+j['’]aime|j['’]aime)\s*[,·-]?\s*[\d.,\s]+[km]?\s*(?:comments?|commentaires?)\s*[-–—:]?\s*/iu;

// Match real recipe section headings without letting promo prose ("la recette en bio") pass.
const SECTION_HEADING_RE =
  /(?:(?:^|[^\p{L}])(?:ingr[ée]dients?|pr[ée]paration|instructions?|[ée]tapes?|steps?|directions?|method)(?=[^\p{L}]|$)|(?:^|\n)\s*recette\s*[:\-–—]|(?:^|\n)\s*(?:ainekset|ainesosat|valmistus(?:ohje)?)(?=[^\p{L}]|$)|(?:ainekset|valmistus(?:ohje)?)\s*:)/iu;

const DIGIT_INGREDIENT_QTY_RE =
  /(?:^|[^\p{L}\d])(?:\d+(?:[.,/\s]\d+|[¼½¾⅓⅔⅛⅜⅝⅞])?|[¼½¾⅓⅔⅛⅜⅝⅞])\s*(?:g|kg|mg|ml|cl|dl|l|oz|lb|cups?|tablespoons?|teaspoons?|tbsps?|tsps?|gram(?:me)?s?|c\.?\s*[àa]\s*[sc]\.?|cas|cac|gousses?|tranches?|bo[îi]tes?|sachets?|pinc[ée]es?|brins?|feuilles?|verres?|pots?|oeufs?|œufs?|tomates?|oignons?|carottes?|pommes?|citrons?|bananes?|cloves?|slices?|cans?|eggs?|onions?|tomatoes?|bananas?|garlic|butter|flour|sugar|milk|cream|oil|salt|pepper|beurre|farine|sucre|lait|cr[èe]me|huile|sel|poivre|rkl|tl|kpl|prk|pkt|ripaus(?:ta)?|kourallinen|kourallista|(?:valkosipulin)?kynttä|kananmunaa?|munaa?|sipulia?|perunaa?|porkkanaa?|tomaattia?|sitruunaa?|voita|sokeria|vehnäjauhoja|maitoa)(?=[^\p{L}]|$)/iu;

const WORD_NUMBER_INGREDIENT_RE =
  /(?:^|[^\p{L}\d])(?:un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|douze|demi|demie|one|two|three|four|five|six|seven|eight|nine|ten|twelve|half|kaksi|kolme|neljä|viisi|kuusi|seitsemän|kahdeksan|yhdeksän|kymmenen|puoli)\s+(?!(?:minuuttia|tuntia|sekuntia|päivää|annosta|henkilöä|kertaa|reseptiä|ohjetta|vinkkiä|kuvaa|minutes?|mins?|heures?|hours?|secondes?|secs?|jours?|days?|personnes?|portions?|servings?|pers\.?|steps?|[ée]tapes?|clics?|clicks?|likes?|comments?|commentaires?|followers?|abonn[ée]s?|photos?|vid[ée]os?|reels?|posts?|liens?|links?|comptes?|accounts?|fois|times?|choses?|things?|id[ée]es?|ideas?|astuces?|tips?|recettes?|recipes?|d[ée]lices?|plats?|repas|meals?)(?=[^\p{L}]|$))[\p{L}]{3,}/iu;

const hasIngredientQuantity = (text: string): boolean =>
  DIGIT_INGREDIENT_QTY_RE.test(text) || WORD_NUMBER_INGREDIENT_RE.test(text);

const countInlineIngredientMentions = (text: string): number => {
  const digitMatches = text.match(new RegExp(DIGIT_INGREDIENT_QTY_RE.source, "giu")) ?? [];
  const wordMatches = text.match(new RegExp(WORD_NUMBER_INGREDIENT_RE.source, "giu")) ?? [];
  return digitMatches.length + wordMatches.length;
};

const BULLET_LINE_RE = /^[-•*–—]\s+\S{2,}/;

const METHOD_CUE_RE =
  /(?:^|[^\p{L}])(?:preheat|bake|cook|simmer|boil|roast|fry|saut[ée]|whisk|stir|mix|chop|dice|slice|mince|fold|knead|melt|pour(?!\s+\d+\s*(?:personnes?|portions?|pers\.?))|season|serve|drain|blend|marinate|grill|steam|pr[ée]chauff(?:er|ez|e|es)|faites(?:\s+(?:cuire|chauffer|fondre|revenir|dorer))?|fais(?:\s+(?:cuire|chauffer|fondre|revenir|dorer))?|cuire|cuisez|cuis|mijot(?:er|ez|e)|bouill(?:ir|ez)|r[ôo]t(?:ir|issez)|frire|revenir|fouett(?:er|ez|e|es|ons)|m[ée]lang(?:er|ez|e|es|eons)|coup(?:er|ez|e|es|ons)|d[ée]coup(?:er|ez|e)|hach(?:er|ez|e)|[ée]minc(?:er|ez|e)|incorpor(?:er|ez|e)|p[ée]tr(?:ir|issez)|fond(?:re|ez)|vers(?:er|ez|e|es|ons)|assaisonn(?:er|ez|e)|serv(?:ir|ez)|[ée]goutt(?:er|ez|e)|mix(?:er|ez|e)|marin(?:er|ez|e)|grill(?:er|ez|e)|enfourn(?:er|ez|e|es|ons)|ajout(?:er|ez|e|es|ons)|laiss(?:er|ez|e|es|ons)|chauff(?:er|ez|e|es|ons)|batt(?:re|ez|s)|[ée]pluch(?:er|ez|e)|[ée]tal(?:er|ez|e)|r[âa]p(?:er|ez|e)|saupoudr(?:er|ez|e)|sekoita|(?<!(?:lue|katso)\s)lisää|paista|kuumenna|keitä|kiehauta|hauduta|vatkaa|vaivaa|kaada|leikkaa|pilko|viipaloi|kuullota|kuori|hienonna|mausta|sulata|kypsennä|jäähdytä|ripottele|voitele|levitä|murskaa|paahda|raasta|soseuta|kauli)(?=[^\p{L}]|$)/giu;

const stripSocialNoise = (raw: string): string => {
  const scrubbed = scrubCaptureText(raw, 40_000);
  const keptLines: string[] = [];

  for (const line of scrubbed.split("\n")) {
    const trimmed = line.trim();
    if (trimmed === "") continue;

    let cleaned = trimmed
      .replace(ENGAGEMENT_RE, "")
      .replace(/https?:\/\/\S+/giu, " ")
      .replace(INLINE_PROMO_RE, " ")
      .replace(/([\d¼½¾⅓⅔⅛⅜⅝⅞]\s*(?:kg|g|ml|cl|dl|l|oz|cups?|tbsp|tsp)?\s+)#(?=\p{L})/giu, "$1")
      .replace(/(?:^|\s)#[\p{L}\p{N}_]+/gu, " ")
      .trim();
    if (cleaned === "" || /^(?:@[\w.]+\s*)+$/.test(cleaned)) continue;

    if (PROMO_LINE_PATTERNS.some((re) => re.test(cleaned))) {
      if (!hasIngredientQuantity(cleaned) && !cleaned.match(METHOD_CUE_RE)) continue;
      cleaned = cleaned.replace(/\b(?:abonne[- ]toi|follow me|dm me)\b/giu, " ");
    }

    keptLines.push(cleaned.replace(/\s+/g, " ").trim());
  }

  return keptLines.join("\n").trim();
};

export const scoreEvidenceSufficiency = (input: SufficiencyInput): SufficiencyResult => {
  const rawCombined = input.texts
    .map((t) => t.trim())
    .filter((t) => t !== "")
    .join("\n");

  const isLoginWallRaw = LOGIN_WALL_PATTERNS.some((re) => re.test(rawCombined));
  const cleanedText = stripSocialNoise(rawCombined);

  if (input.hasStructuredRecipe) {
    return {
      level: "strong",
      reasonCode: null,
      cleanedText,
      signals: {
        ingredientLikeLines: 3,
        methodCueCount: 1,
        hasSectionHeading: true,
        charCount: cleanedText.length,
        isLoginWall: false,
      },
    };
  }

  const lines = cleanedText
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "");

  let ingredientLikeLines = 0;
  for (const line of lines) {
    if (hasIngredientQuantity(line)) {
      ingredientLikeLines += 1;
    } else if (BULLET_LINE_RE.test(line) && line.length <= 120) {
      ingredientLikeLines += 1;
    }
  }

  // Also count inline quantity-ingredient mentions in single-paragraph prose / voice transcripts.
  if (ingredientLikeLines < 3) {
    ingredientLikeLines = Math.max(ingredientLikeLines, countInlineIngredientMentions(cleanedText));
  }

  const methodMatches = cleanedText.match(METHOD_CUE_RE);
  const methodCueCount = methodMatches?.length ?? 0;
  const hasSectionHeading = SECTION_HEADING_RE.test(cleanedText);
  const charCount = cleanedText.length;

  const hasRecipeCues =
    ingredientLikeLines >= 2 || (ingredientLikeLines >= 1 && methodCueCount >= 1);

  if (isLoginWallRaw && !hasRecipeCues) {
    return {
      level: "weak",
      reasonCode: CAPTURE_REASON_CODES.LOGIN_WALL,
      cleanedText,
      signals: {
        ingredientLikeLines,
        methodCueCount,
        hasSectionHeading,
        charCount,
        isLoginWall: true,
      },
    };
  }

  const isDirectUserInput =
    input.source === "user_direct" || input.hasUserText === true || input.hasTranscript === true;

  const isStrong =
    (ingredientLikeLines >= 3 && (methodCueCount >= 1 || hasSectionHeading)) ||
    (ingredientLikeLines >= 2 && methodCueCount >= 2 && charCount >= 35) ||
    (hasSectionHeading && ingredientLikeLines >= 2 && charCount >= 60);

  if (isStrong) {
    return {
      level: "strong",
      reasonCode: null,
      cleanedText,
      signals: {
        ingredientLikeLines,
        methodCueCount,
        hasSectionHeading,
        charCount,
        isLoginWall: false,
      },
    };
  }

  const isAmbiguous =
    (charCount >= 50 && (ingredientLikeLines >= 2 || methodCueCount >= 2 || hasSectionHeading)) ||
    (isDirectUserInput && ingredientLikeLines >= 1 && methodCueCount >= 1) ||
    (isDirectUserInput && charCount >= 20 && (ingredientLikeLines >= 1 || methodCueCount >= 1));

  if (isAmbiguous) {
    return {
      level: "ambiguous",
      reasonCode: null,
      cleanedText,
      signals: {
        ingredientLikeLines,
        methodCueCount,
        hasSectionHeading,
        charCount,
        isLoginWall: false,
      },
    };
  }

  return {
    level: "weak",
    reasonCode: CAPTURE_REASON_CODES.INSUFFICIENT_CONTENT,
    cleanedText,
    signals: {
      ingredientLikeLines,
      methodCueCount,
      hasSectionHeading,
      charCount,
      isLoginWall: isLoginWallRaw,
    },
  };
};
