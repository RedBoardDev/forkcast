import { CAPTURE_INTENTS, type CaptureDraft, type CaptureIntent } from "../contracts/capture";
import { type LineInput, QTY_ORIGINS, RECIPE_ORIGINS } from "../contracts/recipe";
import {
  extractDurationsFromText,
  type ParsedIngredientLine,
  parseIngredientLine,
} from "../domain";

const WORD_NUMBERS: Readonly<Record<string, number>> = {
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
};

const METRIC_UNITS = new Map([
  ["mg", { family: "mass", factor: 0.001 }],
  ["g", { family: "mass", factor: 1 }],
  ["kg", { family: "mass", factor: 1000 }],
  ["ml", { family: "volume", factor: 1 }],
  ["cl", { family: "volume", factor: 10 }],
  ["dl", { family: "volume", factor: 100 }],
  ["l", { family: "volume", factor: 1000 }],
]);

const isNumberToken = (token: string): boolean =>
  /^\p{N}/u.test(token) || Object.hasOwn(WORD_NUMBERS, token.toLowerCase());

const STOPWORDS = new Set([
  "de",
  "du",
  "des",
  "la",
  "le",
  "les",
  "un",
  "une",
  "et",
  "ou",
  "au",
  "aux",
  "en",
  "pour",
  "avec",
  "sans",
  "sur",
  "dans",
  "the",
  "of",
  "and",
  "or",
  "for",
  "with",
  "without",
  "fresh",
  "frais",
  "fraiche",
  "fraiches",
  "fines",
  "fin",
  "gros",
  "grosse",
  "petit",
  "petite",
  "petits",
  "petites",
  "grand",
  "grande",
  "large",
  "small",
  "medium",
  "moyen",
  "moyenne",
]);

interface EvidenceOccurrence {
  readonly tokens: readonly string[];
  readonly line: ParsedIngredientLine;
}

interface EvidenceNumbers {
  readonly ingredients: Map<string, EvidenceOccurrence[]>;
  readonly servingsNumbers: Set<number>;
  readonly durationMinutes: Set<number>;
}

const foldText = (text: string): string =>
  text
    .replace(/œ/gi, "oe")
    .replace(/æ/gi, "ae")
    .replace(/ß/g, "ss")
    .replace(/(\d)(?=[¼½¾⅐⅑⅒⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/g, "$1 ")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/⁄/g, "/")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\s+/g, " ")
    .trim();

const singular = (word: string): string => {
  if (word.endsWith("oes")) return word.slice(0, -2);
  if (word.length >= 4 && /(?:s|aux)$/.test(word)) return word.slice(0, -1);
  return word;
};

const extractIngredientTokens = (text: string): string[] => {
  const tokens = foldText(text).match(/[a-z]{3,}/g) ?? [];
  return tokens.filter((token) => !STOPWORDS.has(token)).map(singular);
};

const stripNonIngredientNumbers = (text: string, evidence: EvidenceNumbers): string => {
  const raw = text
    .replace(
      /\b([\p{N}\p{L}]{1,12})\s+(\p{L}{1,40})\s*[,—–-]\s*(?:pardon|sorry|actually|plutôt|rather)[, ]+([\p{N}\p{L}]{1,12})(?:\s+\2)?(?=[.!?,]|$)/giu,
      (match, before: string, noun: string, after: string) =>
        isNumberToken(before) && isNumberToken(after) ? `${after} ${noun}` : match,
    )
    .replace(
      /\b(?:thermostat|th\.?)\s*\d{1,2}\b|\b\d+(?:[.,]\d+)?\s*(?:°\s*[cf]?|deg(?:rees?|r[ée]s?)?\b|%|cm\b)/gi,
      "|",
    )
    .replace(
      /\b((?:serves|pour|servings?|portions?)\s*:?\s+)([a-z]{2,12})\b/gi,
      (match, prefix: string, word: string) => {
        const value = WORD_NUMBERS[word.toLowerCase()];
        return value !== undefined && Number.isInteger(value) ? `${prefix}${value}` : match;
      },
    )
    .replace(
      /\b([a-z]+)(?=\s+(?:minutes?|mins?|heures?|hours?|secondes?|seconds?|personnes?|portions?|servings?|people)\b)/gi,
      (word) => {
        const value = WORD_NUMBERS[word.toLowerCase()];
        return value !== undefined && Number.isInteger(value) ? String(value) : word;
      },
    );
  let stripped = "";
  let offset = 0;
  for (const duration of extractDurationsFromText(raw)) {
    evidence.durationMinutes.add(Math.round(duration.seconds / 60));
    stripped += `${raw.slice(offset, duration.start)}|`;
    offset = duration.end;
  }
  stripped += raw.slice(offset);
  // A yield in cookies and the English instruction “pour 2 cups” are not serving counts.
  return stripped.replace(
    /\b(?:(\d{1,3})(?:\s*(?:-|–|à|to)\s*(\d{1,3}))?\s*(?:personnes?|portions?|servings?|pers|parts?|people)\b|(?:pour|serves|servings?|portions?)(?:\s*:\s*|\s+)(\d{1,3})(?:\s*(?:-|–|à|to)\s*(\d{1,3}))?(?=\s*(?:$|[.,](?!\d)|[|;:!?)\n])))/gi,
    (
      _label,
      a: string | undefined,
      b: string | undefined,
      c: string | undefined,
      d: string | undefined,
    ) => {
      for (const number of [a, b, c, d]) {
        if (number !== undefined) evidence.servingsNumbers.add(Number(number));
      }
      return "|";
    },
  );
};

const indexIngredientAmounts = (
  clause: string,
  language: string,
  evidence: EvidenceNumbers,
): void => {
  if (!/\p{L}/u.test(clause)) return;
  const words = /\p{N}+|\p{L}+/gu;
  for (let match = words.exec(clause); match !== null; match = words.exec(clause)) {
    if (!isNumberToken(match[0])) continue;
    const prefix = clause.slice(Math.max(0, match.index - 16), match.index);
    const start = /(?:^|\s)[.,]$/.test(prefix) ? match.index - 1 : match.index;
    const fragment = clause.slice(start, start + 160);
    if (/^\d+[.):](?:\s|$)/.test(fragment)) continue;
    if (!/\p{L}/u.test(fragment) && !/:\s*$/.test(prefix)) continue;
    const parsed = parseIngredientLine(fragment, { language });
    if (parsed.quantityMin === null) continue;
    const reversedName =
      parsed.nameText === parsed.rawText
        ? /([\p{L}][\p{L} ’'-]{1,60})\s*:\s*$/u.exec(
            clause.slice(Math.max(0, start - 64), start),
          )?.[1]
        : undefined;
    if (parsed.nameText === parsed.rawText && reversedName === undefined) continue;

    // Skip the rest of the same quantity (fraction, range, pack) before looking for the next one.
    const nameOffset = fragment.indexOf(parsed.nameText.split(" ", 1)[0] ?? "");
    if (nameOffset > 0) words.lastIndex = Math.max(words.lastIndex, start + nameOffset);
    if (/(?:[~≈]|\b(?:about|approx(?:imately)?|environ)\.?)\s*$/iu.test(prefix)) continue;
    const name =
      reversedName ??
      parsed.nameText.split(/[\p{N}]|\b(?:and|with|et|avec|puis|then)\b/iu, 1)[0] ??
      "";
    const tokens = extractIngredientTokens(name);
    const first = tokens[0];
    if (first === undefined) continue;
    const entries = evidence.ingredients.get(first) ?? [];
    entries.push({ line: parsed, tokens });
    evidence.ingredients.set(first, entries);
  }
};

const extractEvidenceNumbers = (
  evidenceTexts: readonly string[],
  language: string,
): EvidenceNumbers => {
  const evidence: EvidenceNumbers = {
    ingredients: new Map(),
    servingsNumbers: new Set(),
    durationMinutes: new Set(),
  };
  for (const raw of evidenceTexts) {
    for (const line of raw.split(/[\n;|•]/)) {
      const normalized = stripNonIngredientNumbers(line.replace(/\s+/g, " "), evidence);
      for (const clause of normalized.split(/\||,(?!\d)/)) {
        indexIngredientAmounts(clause, language, evidence);
      }
    }
  }
  return evidence;
};

const sameMeasure = (
  actual: number | null,
  actualUnit: string | null,
  expected: number | null,
  expectedUnit: string | null,
): boolean => {
  if (actual === null || expected === null) return actual === expected;
  if (actualUnit === expectedUnit) return Math.abs(actual - expected) <= 0.00005;
  if (actualUnit === null || expectedUnit === null) return false;
  const a = METRIC_UNITS.get(actualUnit);
  const b = METRIC_UNITS.get(expectedUnit);
  if (a === undefined || b === undefined || a.family !== b.family) return false;
  return (
    Math.abs(actual * a.factor - expected * b.factor) <= 0.00005 * Math.min(a.factor, b.factor)
  );
};

const isCorroborated = (line: LineInput, evidence: EvidenceNumbers, visual: boolean): boolean => {
  const tokens = extractIngredientTokens(line.nameText || line.rawText);
  const candidates = evidence.ingredients.get(tokens[0] ?? "") ?? [];
  let mentioned = false;
  for (const occurrence of candidates) {
    if (!tokens.every((token, i) => occurrence.tokens[i] === token)) continue;
    mentioned = true;
    const source = occurrence.line;
    if (
      sameMeasure(source.quantityMin, source.unitId, line.quantityMin, line.unitId) &&
      sameMeasure(source.quantityMax, source.unitId, line.quantityMax, line.unitId) &&
      sameMeasure(source.packSize, source.packUnitId, line.packSize, line.packUnitId) &&
      foldText(source.unitRaw ?? "") === foldText(line.unitRaw ?? "")
    ) {
      return true;
    }
  }
  return visual && !mentioned;
};

export interface VerifyDraftOptions {
  readonly intent: CaptureIntent;
  /**
   * Set to true when the recipe was extracted from visual evidence (photos or video keyframes).
   * Verification still runs: uncertain lines (by index or normalized text) and conflicts with
   * accompanying textual evidence are marked `estimated`.
   */
  readonly hasVisualEvidence?: boolean | undefined;
  readonly uncertainLineIndexes?: readonly number[] | undefined;
  readonly uncertainLineTexts?: readonly string[] | undefined;
}

/**
 * Verifies AI-extracted numeric claims against source evidence with local contextual matching.
 * Downgrades unsupported quantities to `qtyOrigin: "estimated"` without deleting them.
 * For `intent: "generate"`, enforces `origin: "ai_generated"` and marks all quantities `estimated`.
 */
export const verifyDraftFacts = (
  draft: CaptureDraft,
  evidenceTexts: readonly string[],
  options: VerifyDraftOptions,
): CaptureDraft => {
  if (options.intent === CAPTURE_INTENTS.GENERATE) {
    const hasAnyTime =
      draft.times.prepMin !== null || draft.times.cookMin !== null || draft.times.totalMin !== null;

    return {
      ...draft,
      origin: RECIPE_ORIGINS.AI_GENERATED,
      servingsEstimated: draft.servings !== null,
      timesEstimated: hasAnyTime,
      groups: draft.groups.map((group) => ({
        ...group,
        lines: group.lines.map((line) => ({
          ...line,
          qtyOrigin: line.quantityMin === null ? QTY_ORIGINS.UNSPECIFIED : QTY_ORIGINS.ESTIMATED,
        })),
      })),
    };
  }

  const hasVisualEvidence = options.hasVisualEvidence === true;
  const evidence = extractEvidenceNumbers(evidenceTexts, draft.language);
  const uncertainIndexes = new Set(options.uncertainLineIndexes ?? []);
  const uncertainFolded = (options.uncertainLineTexts ?? [])
    .map((entry) => foldText(entry))
    .filter((entry) => entry !== "");

  let estimatedCount = 0;
  let flatLineIndex = 0;

  const groups = draft.groups.map((group) => ({
    ...group,
    lines: group.lines.map((line) => {
      const currentIdx = flatLineIndex++;
      if (line.quantityMin === null) {
        return { ...line, qtyOrigin: QTY_ORIGINS.UNSPECIFIED };
      }

      const foldedRaw = foldText(line.rawText);
      const foldedName = foldText(line.nameText);
      const markedUncertain =
        uncertainIndexes.has(currentIdx) ||
        uncertainFolded.some(
          (u) =>
            u === foldedRaw ||
            u === foldedName ||
            (u.length >= 4 && (foldedRaw.includes(u) || u.includes(foldedRaw))),
        );

      if (
        line.qtyOrigin === QTY_ORIGINS.ESTIMATED ||
        markedUncertain ||
        !isCorroborated(line, evidence, hasVisualEvidence)
      ) {
        estimatedCount += 1;
        return { ...line, qtyOrigin: QTY_ORIGINS.ESTIMATED };
      }
      return { ...line, qtyOrigin: QTY_ORIGINS.SOURCE };
    }),
  }));

  const servingsEstimated =
    draft.servingsEstimated ||
    (draft.servings !== null &&
      (!hasVisualEvidence || evidence.servingsNumbers.size > 0) &&
      !evidence.servingsNumbers.has(draft.servings));

  let timesEstimated = draft.timesEstimated;
  const nonNullTimes = [draft.times.prepMin, draft.times.cookMin, draft.times.totalMin].filter(
    (t): t is number => t !== null && t > 0,
  );
  if (!hasVisualEvidence && nonNullTimes.length > 0 && !timesEstimated) {
    const allCorroborated = nonNullTimes.every((t) => {
      if (evidence.durationMinutes.has(t)) return true;
      // Allow totalMin = prepMin + cookMin when both parts are corroborated.
      if (
        t === draft.times.totalMin &&
        draft.times.prepMin !== null &&
        draft.times.cookMin !== null &&
        draft.times.prepMin + draft.times.cookMin === t &&
        evidence.durationMinutes.has(draft.times.prepMin) &&
        evidence.durationMinutes.has(draft.times.cookMin)
      ) {
        return true;
      }
      return false;
    });
    if (!allCorroborated) {
      timesEstimated = true;
    }
  }

  const warnings = [...draft.warnings];
  if (estimatedCount > 0) {
    const warning = `${estimatedCount} ingredient ${estimatedCount === 1 ? "quantity was" : "quantities were"} not explicitly confirmed in the source and marked as estimated.`;
    if (!warnings.includes(warning)) warnings.push(warning);
  }

  return {
    ...draft,
    servingsEstimated,
    timesEstimated,
    groups,
    warnings,
  };
};
