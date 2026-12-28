import type { CaptureDraft } from "../contracts/capture";
import { MATCH_STATUSES, RECIPE_ORIGINS } from "../contracts/recipe";
import { isSafeHttpUrl } from "../contracts/url";
import { extractDurationsFromText, parseIngredientLine, type UnitAliasLookup } from "../domain";
import { parseJsonLdBlock, scrubCaptureText } from "./scrubber";
import { detectSourceKind } from "./url-identity";

const MAX_WALK_DEPTH = 20;
const MAX_WALK_NODES = 2_000;

export interface SchemaOrgExtractionOptions {
  readonly sourceUrl?: string | null | undefined;
  readonly languageHint?: string | undefined;
  readonly unitLookup?: UnitAliasLookup | undefined;
}

export interface SchemaOrgExtractionResult {
  readonly draft: CaptureDraft;
  readonly isComplete: boolean;
  readonly multipleRecipes: boolean;
  readonly imageUrl: string | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const asArray = (value: unknown): unknown[] =>
  value === undefined || value === null ? [] : Array.isArray(value) ? value : [value];

const isType = (node: Record<string, unknown>, target: string): boolean => {
  const targetLower = target.toLowerCase();
  for (const entry of asArray(node["@type"])) {
    if (typeof entry !== "string") continue;
    const clean = entry
      .trim()
      .replace(/^(?:https?:\/\/schema\.org\/|schema:)/i, "")
      .toLowerCase();
    if (clean === targetLower) return true;
  }
  return false;
};

interface WalkState {
  visited: Set<object>;
  nodesVisited: number;
  byId: Map<string, Record<string, unknown>>;
  recipes: Record<string, unknown>[];
  mainEntities: Set<unknown>;
}

const indexNode = (value: unknown, depth: number, state: WalkState): void => {
  if (depth > MAX_WALK_DEPTH || state.nodesVisited >= MAX_WALK_NODES) return;
  if (Array.isArray(value)) {
    for (const item of value) indexNode(item, depth + 1, state);
    return;
  }
  if (!isRecord(value)) return;
  if (state.visited.has(value)) return;
  state.visited.add(value);
  state.nodesVisited += 1;

  const id = value["@id"];
  if (typeof id === "string" && id.trim() !== "") {
    const existing = state.byId.get(id);
    if (existing === undefined || Object.keys(value).length > Object.keys(existing).length) {
      state.byId.set(id, value);
    }
  }

  for (const entity of asArray(value.mainEntity)) {
    state.mainEntities.add(isRecord(entity) ? (entity["@id"] ?? entity) : entity);
  }
  if (isType(value, "Recipe")) {
    state.recipes.push(value);
  }

  for (const child of Object.values(value)) {
    indexNode(child, depth + 1, state);
  }
};

const resolveRef = (
  value: unknown,
  byId: ReadonlyMap<string, Record<string, unknown>>,
  seenIds: Set<string> = new Set(),
): unknown => {
  if (!isRecord(value)) return value;
  const id = value["@id"];
  const keys = Object.keys(value);
  if (typeof id === "string" && keys.length <= 2 && !seenIds.has(id)) {
    const target = byId.get(id);
    if (target !== undefined && target !== value) {
      seenIds.add(id);
      return resolveRef(target, byId, seenIds);
    }
  }
  return value;
};

const firstString = (
  value: unknown,
  byId: ReadonlyMap<string, Record<string, unknown>>,
  maxChars = 5_000,
): string | null => {
  for (const item of asArray(value)) {
    const resolved = resolveRef(item, byId);
    if (typeof resolved === "string") {
      const cleaned = scrubCaptureText(resolved, maxChars);
      if (cleaned !== "") return cleaned;
    } else if (isRecord(resolved)) {
      const raw = resolved["@value"] ?? resolved.name;
      if (typeof raw !== "string") continue;
      const cleaned = scrubCaptureText(raw, maxChars);
      if (cleaned !== "") return cleaned;
    }
  }
  return null;
};

const minutesInRange = (value: number): number | null =>
  Number.isFinite(value) && value >= 0 && value <= 2_147_483_647 ? Math.round(value) : null;

export const parseIsoDurationMinutes = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return minutesInRange(value);
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed === "") return null;

  const iso =
    /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+(?:[.,]\d+)?)H)?(?:(\d+(?:[.,]\d+)?)M)?(?:(\d+(?:[.,]\d+)?)S)?)?$/i.exec(
      trimmed,
    );
  if (iso !== null && /\d/.test(trimmed) && !/T$/i.test(trimmed)) {
    const weeks = Number(iso[1] ?? 0);
    const days = Number(iso[2] ?? 0);
    const hours = Number((iso[3] ?? "0").replace(",", "."));
    const mins = Number((iso[4] ?? "0").replace(",", "."));
    const secs = Number((iso[5] ?? "0").replace(",", "."));
    const total = weeks * 7 * 24 * 60 + days * 24 * 60 + hours * 60 + mins + secs / 60;
    return minutesInRange(total);
  }

  if (/^[-+]?P[\dT]/i.test(trimmed) || /^-/.test(trimmed)) return null;
  // Fallback for loose durations written in schema fields like "45 min" or "1 h 20".
  const extracted = extractDurationsFromText(trimmed);
  if (extracted[0] !== undefined) {
    return Math.round(extracted[0].seconds / 60);
  }
  return null;
};

const SERVINGS_LABEL_RE =
  /^(?:(?:pour|serves?|yields?|makes?)\s+)?(\d{1,2})(?:\s*(?:-|–|—|à|to)\s*(\d{1,2}))?\s*(?:servings?|portions?|personnes?|pers\.?|people|parts?|couverts?|assiettes?|annos(?:ta)?|hengelle|henkilölle|hlö(?:lle)?)?(\s+as\s+an?\s+(?:side|main|starter|appeti[sz]er|meal)(?:\s+(?:dish|course))?)?$/i;

const SERVINGS_CONTAINS_RE =
  /(?:^|[\s(])(?:serves?\s+(\d{1,2})|(\d{1,2})\s*(?:servings?|portions?|personnes?|pers|people|parts?|annos(?:ta)?|hengelle|henkilölle|hlö(?:lle)?))(?![\p{L}\p{N}])/iu;

const yieldText = (entry: unknown): string => {
  if (typeof entry === "number" && Number.isInteger(entry) && entry > 0) return String(entry);
  if (typeof entry === "string") return scrubCaptureText(entry, 120);
  if (!isRecord(entry)) return "";
  const value = entry.value ?? entry["@value"];
  if (typeof value !== "string" && typeof value !== "number") return "";
  const unit = typeof entry.unitText === "string" ? entry.unitText : "";
  return scrubCaptureText(`${String(value)} ${unit}`, 120);
};

export const parseRecipeYield = (
  raw: unknown,
): { readonly servings: number | null; readonly yieldLabel: string | null } => {
  const candidates = asArray(raw).map(yieldText).filter(Boolean);
  // A bare number alongside "45 cookies" is an item count, not a serving count.
  const descriptive = candidates.filter((label) => /\p{L}/u.test(label));
  for (const label of descriptive.length === 0 ? candidates : descriptive) {
    const exact = SERVINGS_LABEL_RE.exec(label);
    if (exact !== null) {
      const count = Number(exact[1]);
      const upper = Number(exact[2] ?? count);
      if (count >= 1 && count <= (descriptive.length === 0 ? 24 : 50) && upper >= count) {
        const isPlainCount = exact[2] === undefined && exact[3] === undefined;
        return { servings: count, yieldLabel: isPlainCount ? null : label };
      }
      continue;
    }
    const embedded = SERVINGS_CONTAINS_RE.exec(label);
    if (embedded !== null) {
      const count = Number(embedded[1] ?? embedded[2]);
      if (count >= 1 && count <= 50) return { servings: count, yieldLabel: label };
    }
  }
  return { servings: null, yieldLabel: descriptive[0] ?? candidates[0] ?? null };
};

interface ExtractedStep {
  readonly sectionTitle: string | null;
  readonly text: string;
  readonly durationSec: number | null;
}

const pushStepText = (
  steps: ExtractedStep[],
  rawText: string,
  sectionTitle: string | null,
): void => {
  const cleaned = scrubCaptureText(rawText, 5_000);
  if (cleaned === "") return;
  const durations = extractDurationsFromText(cleaned);
  steps.push({
    sectionTitle,
    text: cleaned,
    durationSec: durations[0]?.seconds ?? null,
  });
};

const flattenInstructions = (
  value: unknown,
  byId: ReadonlyMap<string, Record<string, unknown>>,
  sectionTitle: string | null,
  steps: ExtractedStep[],
  seen = new Set<object>(),
  depth = 0,
): void => {
  if (depth > MAX_WALK_DEPTH || steps.length >= 200) return;
  if (typeof value === "string") {
    const cleaned = scrubCaptureText(value, 20_000);
    if (cleaned === "") return;
    const paragraphs = cleaned
      .split(/\n+/)
      .map((line) => line.replace(/^\s*(?:\d+[.)](?!\d)\s*|[-•*]\s*)/, "").trim())
      .filter((line) => line !== "");
    for (const paragraph of paragraphs) {
      if (steps.length >= 200) break;
      pushStepText(steps, paragraph, sectionTitle);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      if (steps.length >= 200) break;
      flattenInstructions(item, byId, sectionTitle, steps, seen, depth + 1);
    }
    return;
  }
  const resolved = resolveRef(value, byId);
  if (!isRecord(resolved) || seen.has(resolved) || seen.size >= MAX_WALK_NODES) return;
  seen.add(resolved);

  const isSection = isType(resolved, "HowToSection");
  const heading = isSection
    ? (firstString(resolved.name, byId, 200) ?? sectionTitle)
    : sectionTitle;
  const children = resolved.itemListElement ?? resolved["@list"] ?? resolved.item;
  if (children !== undefined) {
    const before = steps.length;
    flattenInstructions(children, byId, heading, steps, seen, depth + 1);
    if (steps.length > before) return;
  }

  const text = firstString(resolved.text ?? resolved["@value"], byId);
  if (text !== null) {
    flattenInstructions(text, byId, heading, steps, seen, depth + 1);
  } else if (!isSection && children === undefined) {
    const name = firstString(resolved.name, byId);
    if (name !== null) pushStepText(steps, name, sectionTitle);
  }
};

const isStepHeading = (text: string): boolean =>
  text.length <= 60 && /^\p{Lu}[\p{Lu}\s'’&/-]{2,}:?$/u.test(text);

/** Some publishers emit section headings ("ICING") as ordinary steps. */
const promoteStepHeadings = (steps: readonly ExtractedStep[]): ExtractedStep[] => {
  const promoted: ExtractedStep[] = [];
  let heading: string | null = null;
  for (const [index, step] of steps.entries()) {
    const next = steps[index + 1];
    if (
      step.sectionTitle === null &&
      isStepHeading(step.text) &&
      next?.sectionTitle === null &&
      !isStepHeading(next.text)
    ) {
      heading = step.text.replace(/:$/, "");
      continue;
    }
    if (step.sectionTitle !== null) heading = null;
    promoted.push(heading === null ? step : { ...step, sectionTitle: heading });
  }
  return promoted;
};

const ingredientLines = (value: unknown, state: WalkState): string[] => {
  const lines: string[] = [];
  const items = isRecord(value) ? (value["@list"] ?? value.itemListElement ?? value) : value;
  for (const item of asArray(items)) {
    const row = resolveRef(item, state.byId);
    const raw = isRecord(row) ? (row.text ?? row["@value"] ?? row.name) : row;
    if (typeof raw !== "string") continue;
    for (const line of scrubCaptureText(raw).split("\n")) {
      const ingredient = scrubCaptureText(line, 500);
      if (ingredient !== "") lines.push(ingredient);
      if (lines.length >= 200) return lines;
    }
  }
  return lines;
};

const extractAuthor = (
  value: unknown,
  byId: ReadonlyMap<string, Record<string, unknown>>,
): string | null => {
  const names = asArray(value).map((item) => {
    const person = resolveRef(item, byId);
    if (!isRecord(person)) return person;
    const { name, familyName } = person;
    // Some publishers put only the given name in `name`.
    return typeof name === "string" && typeof familyName === "string" && !name.includes(familyName)
      ? `${name} ${familyName}`
      : person;
  });
  return firstString(names, byId, 200);
};

const extractImageUrl = (
  value: unknown,
  byId: ReadonlyMap<string, Record<string, unknown>>,
): string | null => {
  for (const item of asArray(value)) {
    const resolved = resolveRef(item, byId);
    if (typeof resolved === "string" && isSafeHttpUrl(resolved)) {
      return resolved.trim();
    }
    if (isRecord(resolved)) {
      const url = resolved.url ?? resolved.contentUrl;
      if (typeof url === "string" && isSafeHttpUrl(url)) {
        return url.trim();
      }
    }
  }
  return null;
};

const normalizeBcp47 = (raw: string | null | undefined): string | null => {
  if (raw === null || raw === undefined) return null;
  const cleaned = raw.trim().replace(/_/g, "-");
  if (/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/i.test(cleaned)) {
    const [lang, ...rest] = cleaned.split("-");
    if (lang === undefined) return null;
    return [lang.toLowerCase(), ...rest].join("-");
  }
  return null;
};

const LANGUAGE_CUES = {
  fr: /(?<!\p{L})(?:cuire|préchauffer|mélanger|ajouter|beurre|farine|oeufs?|œufs?|cuillère|sel|poivre|étapes?|ingrédients?|pour)(?!\p{L})/gu,
  en: /(?<!\p{L})(?:bake|preheat|mix|stir|butter|flour|eggs?|tablespoons?|teaspoons?|salt|pepper|steps?|ingredients?|serves?)(?!\p{L})/gu,
  // Long vowels in word endings are the most reliable Finnish marker in short ingredient lists.
  fi: /(?<!\p{L})(?:rkl|tl|prk|pkt|kpl|sekoita|paista|kuumenna|voita|sokeria|kananmuna|sipuli|ainekset|\p{L}{3,}(?:aa|ää|ssä|stä|llä))(?!\p{L})/gu,
} as const;

const inferLanguage = (text: string, fallback: string): string => {
  const lower = text.toLowerCase();
  const [best, second] = Object.entries(LANGUAGE_CUES)
    .map(([language, cues]) => ({ language, hits: lower.match(cues)?.length ?? 0 }))
    .sort((a, b) => b.hits - a.hits);
  if (best === undefined || best.hits < 2 || best.hits === second?.hits) return fallback;
  return best.language;
};

const extractCandidateRecipe = (
  primary: Record<string, unknown>,
  state: WalkState,
  options: SchemaOrgExtractionOptions,
  multipleRecipes: boolean,
): SchemaOrgExtractionResult => {
  const title = firstString(primary.name, state.byId, 300) ?? "";
  const description = firstString(primary.description, state.byId);
  const cuisine = firstString(primary.recipeCuisine, state.byId, 100);
  const author = extractAuthor(primary.author, state.byId);
  const imageUrl = extractImageUrl(primary.image, state.byId);

  const rawIngredients = ingredientLines(primary.recipeIngredient ?? primary.ingredients, state);
  const flattenedSteps: ExtractedStep[] = [];
  flattenInstructions(primary.recipeInstructions, state.byId, null, flattenedSteps);
  const steps = promoteStepHeadings(flattenedSteps);

  const combinedSample = [
    title,
    description ?? "",
    ...rawIngredients.slice(0, 8),
    steps[0]?.text ?? "",
  ].join(" ");
  const language =
    normalizeBcp47(firstString(primary.inLanguage, state.byId)) ??
    inferLanguage(combinedSample, normalizeBcp47(options.languageHint) ?? "fr");

  const parsedLines = rawIngredients.map((rawText) => {
    const parsed = parseIngredientLine(rawText, {
      language,
      unitLookup: options.unitLookup,
    });
    return {
      rawText: parsed.rawText,
      nameText: scrubCaptureText(parsed.nameText, 200),
      note: parsed.note === null ? null : scrubCaptureText(parsed.note, 500),
      quantityMin: parsed.quantityMin,
      quantityMax: parsed.quantityMax,
      unitId: parsed.unitId,
      unitRaw: parsed.unitRaw === null ? null : scrubCaptureText(parsed.unitRaw, 100),
      packSize: parsed.packSize,
      packUnitId: parsed.packUnitId,
      qtyOrigin: parsed.qtyOrigin,
      optional: parsed.optional,
      ingredientId: null,
      matchStatus: MATCH_STATUSES.UNMATCHED,
      matchConfidence: null,
    };
  });

  const rawPrepMin = parseIsoDurationMinutes(primary.prepTime);
  const rawCookMin = parseIsoDurationMinutes(primary.cookTime);
  const rawTotalMin = parseIsoDurationMinutes(primary.totalTime);
  const totalMin =
    rawTotalMin ??
    (rawPrepMin !== null && rawCookMin !== null ? minutesInRange(rawPrepMin + rawCookMin) : null);

  const { servings, yieldLabel } = parseRecipeYield(primary.recipeYield);

  const rawSourceUrl = options.sourceUrl ?? null;
  const sourceUrl = rawSourceUrl !== null && isSafeHttpUrl(rawSourceUrl) ? rawSourceUrl : null;
  const sourceKind = sourceUrl === null ? null : detectSourceKind(sourceUrl);

  const isComplete = title !== "" && parsedLines.length > 0 && steps.length > 0;
  const warnings: string[] = [];
  if (multipleRecipes) {
    warnings.push("Multiple recipes were found on this page; imported the primary recipe.");
  }

  const draft: CaptureDraft = {
    title: title || "Untitled recipe",
    language,
    description,
    cuisine,
    servings,
    servingsEstimated: false,
    yieldLabel,
    // Publishers emit PT0M for "not filled in", so zero is not a stated duration.
    times: {
      prepMin: rawPrepMin || null,
      cookMin: rawCookMin || null,
      totalMin: totalMin || null,
    },
    timesEstimated: false,
    groups: [{ title: null, lines: parsedLines }],
    steps,
    source: {
      kind: sourceKind,
      url: sourceUrl,
      author,
    },
    origin: RECIPE_ORIGINS.CAPTURED,
    imageAssetId: null,
    warnings,
    duplicateRecipeId: null,
    sourceUrl,
  };

  return {
    draft,
    isComplete,
    multipleRecipes,
    imageUrl,
  };
};

export const extractSchemaOrgRecipe = (
  jsonLdStrings: readonly string[],
  options: SchemaOrgExtractionOptions = {},
): SchemaOrgExtractionResult | null => {
  const state: WalkState = {
    visited: new Set<object>(),
    nodesVisited: 0,
    byId: new Map(),
    recipes: [],
    mainEntities: new Set(),
  };

  for (const raw of jsonLdStrings) {
    if (state.nodesVisited >= MAX_WALK_NODES) break;
    const parsed = parseJsonLdBlock(raw);
    if (parsed !== null) indexNode(parsed, 0, state);
  }

  const isPrimary = (node: Record<string, unknown>) =>
    state.mainEntities.has(node["@id"] ?? node) || node.mainEntityOfPage !== undefined;
  state.recipes.sort((a, b) => Number(isPrimary(b)) - Number(isPrimary(a)));
  let best: SchemaOrgExtractionResult | null = null;
  let bestScore = -1;
  for (const node of state.recipes) {
    const candidate = extractCandidateRecipe(node, state, options, state.recipes.length > 1);
    if (candidate.isComplete) return candidate;
    const score = (candidate.draft.groups[0]?.lines.length ?? 0) + candidate.draft.steps.length;
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
};
