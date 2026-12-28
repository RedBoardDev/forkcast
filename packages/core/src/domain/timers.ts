export interface ExtractedDuration {
  readonly label: string;
  readonly seconds: number;
  readonly start: number;
  readonly end: number;
}

const COMPOUND_HM =
  /\b(\d{1,2})\s*(?:heures?|hours?|hrs?|h)\s*([0-5]?\d)(?:\s*(?:minutes?|mins?|mn|m))?\b(?!\s*(?:seconds?|secondes?|secs?|s)\b)/gi;

const TIME_VALUE = String.raw`(?:\d{1,3}\s+)?\d{1,2}\/\d{1,2}|(?:\d{1,3}\s*)?[¼½¾]|\d{1,3}(?:[.,]\d+)?`;
const SINGLE_UNIT = new RegExp(
  String.raw`(^|[^\p{L}\d/])(${TIME_VALUE})(?:\s*(?:-|–|à|to)\s*(${TIME_VALUE}))?\s*(heures?|hours?|hrs?|h|minutes?|mins?|mn|min|secondes?|seconds?|secs?|sec|s)\b`,
  "giu",
);

const parseTimeValue = (raw: string): number => {
  const glyph = /^(?:(\d+)\s*)?([¼½¾])$/.exec(raw);
  if (glyph?.[2] !== undefined) return Number(glyph[1] ?? 0) + ("¼½¾".indexOf(glyph[2]) + 1) / 4;
  const match = /^(?:(\d+)\s+)?(\d+)\/(\d+)$/.exec(raw);
  if (match === null) return Number(raw.replace(",", "."));
  return Number(match[1] ?? 0) + Number(match[2]) / Number(match[3]);
};

const unitMultiplier = (unit: string): number => {
  const u = unit.toLowerCase();
  if (u.startsWith("h")) return 3600;
  if (u.startsWith("m")) return 60;
  return 1;
};

/**
 * Finds durations written in French or English step text (e.g. "20 min", "1 h 30", "10 à 15 min").
 * Ranges use the upper bound so a timer does not cut short a cook step.
 */
export const extractDurationsFromText = (text: string): ExtractedDuration[] => {
  const results: ExtractedDuration[] = [];
  const occupied: Array<readonly [number, number]> = [];

  for (const match of text.matchAll(COMPOUND_HM)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    const hours = Number(match[1]);
    const mins = Number(match[2]);
    if (hours === 0 && mins === 0) continue;
    occupied.push([start, end]);
    results.push({
      label: match[0].trim(),
      seconds: hours * 3600 + mins * 60,
      start,
      end,
    });
  }

  let compoundIndex = 0;
  for (const match of text.matchAll(SINGLE_UNIT)) {
    const start = match.index + (match[1]?.length ?? 0);
    const end = match.index + match[0].length;
    while (compoundIndex < occupied.length && (occupied[compoundIndex]?.[1] ?? 0) <= start) {
      compoundIndex += 1;
    }
    const compound = occupied[compoundIndex];
    if (compound !== undefined && compound[0] < end) continue;
    const first = parseTimeValue(match[2] ?? "");
    const second = match[3] === undefined ? null : parseTimeValue(match[3]);
    const value = second !== null && second >= first ? second : first;
    const unit = match[4] ?? "s";
    const seconds = Math.round(value * unitMultiplier(unit));
    if (!Number.isFinite(seconds) || seconds <= 0) continue;
    results.push({
      label: text.slice(start, end),
      seconds,
      start,
      end,
    });
  }

  return results.sort((a, b) => a.start - b.start);
};

/** Formats remaining seconds as `mm:ss` or `h:mm:ss` for tabular timer displays. */
export const formatCountdown = (totalSeconds: number): string => {
  const clamped = Math.max(0, Math.ceil(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  return `${pad(minutes)}:${pad(seconds)}`;
};

/** Formats a step duration in seconds into a short pill label (e.g. "20 min", "1 h 15", "45 s"). */
export const formatDurationPill = (seconds: number): string => {
  if (seconds < 60) return `${seconds} s`;
  const totalMinutes = Math.round(seconds / 60);
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, "0")}`;
};

export const remainingSeconds = (endsAtMs: number, nowMs: number): number =>
  Math.max(0, Math.ceil((endsAtMs - nowMs) / 1000));

const STOP_WORDS = new Set([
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
  "of",
  "the",
  "and",
  "or",
  "in",
  "with",
  "to",
  "for",
  "a",
  "an",
  "frais",
  "fraiche",
  "fresh",
  "fin",
  "fine",
  "gros",
  "petit",
  "grand",
]);

const normalizeToken = (value: string): string =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replaceAll("œ", "oe")
    .replaceAll("æ", "ae")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const singularize = (word: string): string => {
  if (word.length <= 3) return word;
  if (word.endsWith("aux") && word.length > 5) return `${word.slice(0, -3)}al`;
  if (word.endsWith("x") || word.endsWith("s")) return word.slice(0, -1);
  return word;
};

const contentWords = (value: string): string[] =>
  normalizeToken(value)
    .split(" ")
    .filter((word) => word.length >= 3 && !STOP_WORDS.has(word))
    .map(singularize);

const DESCRIPTORS = new Set([
  "jaune",
  "vert",
  "verte",
  "rouge",
  "noir",
  "noire",
  "blanc",
  "blanche",
  "rape",
  "rapee",
  "hache",
  "hachee",
  "moulu",
  "moulue",
  "cisele",
  "ciselee",
  "yellow",
  "green",
  "red",
  "black",
  "white",
  "grated",
  "chopped",
  "ground",
  "minced",
]);

/**
 * Returns the keys of ingredient lines mentioned in a cooking step.
 * Uses accent-insensitive singularized word matching so French/English plurals match reliably.
 */
export const matchStepIngredients = (
  stepText: string,
  lines: readonly { readonly key: string; readonly nameText: string }[],
): string[] => {
  const stepNorm = normalizeToken(stepText);
  if (stepNorm === "") return [];
  const stepWords = new Set(contentWords(stepText));
  const matched: string[] = [];
  const mentions = new Map<string, number>();
  const ingredients = lines.map((line) => {
    const words = contentWords(line.nameText);
    for (const word of new Set(words)) mentions.set(word, (mentions.get(word) ?? 0) + 1);
    return { ...line, words };
  });

  for (const { key, nameText, words } of ingredients) {
    const nameNorm = normalizeToken(nameText);
    if (nameNorm === "") continue;
    if (nameNorm.length >= 3 && ` ${stepNorm} `.includes(` ${nameNorm} `)) {
      matched.push(key);
      continue;
    }
    if (words.length === 0) continue;
    const hitCount = words.filter((w) => stepWords.has(w)).length;
    if (hitCount === words.length || (words.length >= 2 && hitCount >= 2)) {
      matched.push(key);
      continue;
    }
    // A step can omit a modifier, but "pepper" cannot distinguish black from white pepper.
    const names = words.filter((word) => !DESCRIPTORS.has(word));
    const [name] = names;
    if (name && names.length === 1 && mentions.get(name) === 1 && stepWords.has(name))
      matched.push(key);
  }
  return matched;
};
