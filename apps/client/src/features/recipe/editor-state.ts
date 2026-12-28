import {
  type GroupInput,
  type IngredientMatchCandidate,
  isSafeHttpUrl,
  type LineInput,
  type MATCH_STATUSES,
  type ParsedIngredientMatch,
  type QTY_ORIGINS,
  type RECIPE_ORIGINS,
  type RecipePatch,
  type RecipeView,
  type RecipeWrite,
  type SOURCE_KINDS,
  type StepInput,
  type Unit,
} from "@forkcast/core/contracts";
import { type ParsedIngredientLine, parseIngredientLine } from "@forkcast/core/domain";

type QtyOrigin = (typeof QTY_ORIGINS)[keyof typeof QTY_ORIGINS];
type MatchStatus = (typeof MATCH_STATUSES)[keyof typeof MATCH_STATUSES];
type RecipeOrigin = (typeof RECIPE_ORIGINS)[keyof typeof RECIPE_ORIGINS];
export type SourceKind = (typeof SOURCE_KINDS)[keyof typeof SOURCE_KINDS];
export type EditorMode = "create" | "edit" | "review";

const MAX_TITLE_LEN = 300;
const MAX_DESCRIPTION_LEN = 5000;
const MAX_CUISINE_LEN = 100;
const MAX_YIELD_LEN = 120;
const MAX_AUTHOR_LEN = 200;
const MAX_GROUP_TITLE_LEN = 200;
const MAX_LINE_NAME_LEN = 200;
const MAX_LINE_NOTE_LEN = 500;
const MAX_UNIT_RAW_LEN = 100;
const MAX_STEP_SECTION_LEN = 200;
const MAX_STEP_TEXT_LEN = 5000;
const MAX_GROUPS_COUNT = 50;
const MAX_LINES_PER_GROUP = 200;
const MAX_STEPS_COUNT = 200;
const MAX_TAGS_COUNT = 50;
const MAX_COLLECTIONS_COUNT = 50;

interface EditorDraftLine {
  readonly key?: string;
  readonly rawText: string;
  readonly nameText: string;
  readonly note?: string | null;
  readonly quantityMin?: number | null;
  readonly quantityMax?: number | null;
  readonly unitId?: string | null;
  readonly unitRaw?: string | null;
  readonly packSize?: number | null;
  readonly packUnitId?: string | null;
  readonly qtyOrigin?: QtyOrigin;
  readonly optional?: boolean;
  readonly ingredientId?: string | null;
  readonly matchStatus?: MatchStatus;
  readonly matchConfidence?: number | null;
  readonly candidates?: readonly IngredientMatchCandidate[];
  readonly matchedLabel?: string | null;
}

interface EditorDraftGroup {
  readonly key?: string;
  readonly title?: string | null;
  readonly lines: readonly EditorDraftLine[];
}

interface EditorDraftStep {
  readonly key?: string;
  readonly sectionTitle?: string | null;
  readonly text: string;
  readonly durationSec?: number | null;
}

export interface EditorInitialDraft {
  readonly title?: string;
  readonly description?: string | null;
  readonly language?: string;
  readonly cuisine?: string | null;
  readonly servings?: number | null;
  readonly servingsEstimated?: boolean;
  readonly yieldLabel?: string | null;
  readonly times?: {
    readonly prepMin?: number | null;
    readonly cookMin?: number | null;
    readonly totalMin?: number | null;
  };
  readonly timesEstimated?: boolean;
  readonly groups?: readonly EditorDraftGroup[];
  readonly steps?: readonly EditorDraftStep[];
  readonly source?: {
    readonly kind?: SourceKind | null;
    readonly url?: string | null;
    readonly author?: string | null;
  };
  readonly origin?: RecipeOrigin;
  readonly imageAssetId?: string | null;
  readonly imageThumbhash?: string | null;
  readonly tagIds?: readonly string[];
  readonly collectionIds?: readonly string[];
  readonly version?: number;
}

export type EditorInitialValue =
  | { readonly kind: "blank" }
  | { readonly kind: "recipe"; readonly recipe: RecipeView }
  | { readonly kind: "draft"; readonly draft: EditorInitialDraft };

export interface EditorLine {
  readonly localId: string;
  readonly serverKey: string | undefined;
  readonly quantityText: string;
  readonly unitId: string | null;
  readonly unitRaw: string | null;
  readonly nameText: string;
  readonly note: string;
  readonly optional: boolean;
  readonly packSizeText: string;
  readonly packUnitId: string | null;
  readonly qtyOrigin: QtyOrigin;
  readonly ingredientId: string | null;
  readonly matchStatus: MatchStatus;
  readonly matchConfidence: number | null;
  readonly matchedLabel: string | null;
  readonly candidates: readonly IngredientMatchCandidate[];
  readonly rawTextOrigin: string | null;
  readonly rawTextDirty: boolean;
}

export interface EditorGroup {
  readonly quickAdd?: string;
  readonly localId: string;
  readonly serverKey: string | undefined;
  readonly title: string;
  readonly lines: readonly EditorLine[];
}

export interface EditorStep {
  readonly localId: string;
  readonly serverKey: string | undefined;
  readonly sectionTitle: string;
  readonly text: string;
  readonly durationMinText: string;
}

type EditorUndoEntry =
  | {
      readonly kind: "insert";
      readonly pasteFallback: boolean | null;
      readonly lineIds: readonly string[];
      readonly placeholder: EditorLine | null;
    }
  | {
      readonly kind: "group";
      readonly item: EditorGroup;
      readonly index: number;
      readonly replacedBlankGroupId: string | null;
    }
  | {
      readonly kind: "line";
      readonly groupId: string;
      readonly item: EditorLine;
      readonly index: number;
      readonly replacedBlankLineId: string | null;
    }
  | {
      readonly kind: "step";
      readonly item: EditorStep;
      readonly index: number;
      readonly replacedBlankStepId: string | null;
    };

export interface EditorState {
  readonly nextLocalSeq: number;
  readonly version: number | null;
  readonly origin: RecipeOrigin;
  readonly imageAssetId: string | null;
  readonly imageThumbhash: string | null;
  readonly title: string;
  readonly description: string;
  readonly language: string;
  readonly cuisine: string;
  readonly servingsText: string;
  readonly servingsEstimated: boolean;
  readonly yieldLabel: string;
  readonly prepMinText: string;
  readonly cookMinText: string;
  readonly totalMinText: string;
  readonly timesEstimated: boolean;
  readonly groups: readonly EditorGroup[];
  readonly steps: readonly EditorStep[];
  readonly sourceKind: SourceKind | null;
  readonly sourceUrl: string;
  readonly sourceAuthor: string;
  readonly tagIds: readonly string[];
  readonly collectionIds: readonly string[];
  readonly undoStack: readonly EditorUndoEntry[];
  readonly dirty: boolean;
}

type EditorMetadataPatch = Partial<
  Pick<
    EditorState,
    | "imageAssetId"
    | "imageThumbhash"
    | "title"
    | "description"
    | "language"
    | "cuisine"
    | "servingsText"
    | "servingsEstimated"
    | "yieldLabel"
    | "prepMinText"
    | "cookMinText"
    | "totalMinText"
    | "timesEstimated"
    | "sourceKind"
    | "sourceUrl"
    | "sourceAuthor"
  >
>;

type EditorLinePatch = Partial<
  Omit<EditorLine, "localId" | "serverKey" | "rawTextOrigin" | "rawTextDirty">
>;

type EditorStepPatch = Partial<Omit<EditorStep, "localId" | "serverKey">>;

export type ParsedInsertLine = Omit<
  EditorLine,
  "localId" | "serverKey" | "rawTextOrigin" | "rawTextDirty"
> & { readonly rawTextOrigin: string | null };

export type EditorAction =
  | { readonly type: "SET_META"; readonly patch: EditorMetadataPatch }
  | { readonly type: "SET_QUICK_ADD"; readonly groupId: string; readonly text: string }
  | {
      readonly type: "COMMIT_QUICK_ADD";
      readonly groupId?: string;
      readonly units: readonly Unit[];
    }
  | { readonly type: "ADD_GROUP" }
  | { readonly type: "UPDATE_GROUP_TITLE"; readonly groupId: string; readonly title: string }
  | { readonly type: "REMOVE_GROUP"; readonly groupId: string }
  | { readonly type: "MOVE_GROUP"; readonly groupId: string; readonly direction: "up" | "down" }
  | { readonly type: "ADD_LINE"; readonly groupId: string }
  | {
      readonly type: "UPDATE_LINE";
      readonly groupId: string;
      readonly lineId: string;
      readonly patch: EditorLinePatch;
    }
  | { readonly type: "REMOVE_LINE"; readonly groupId: string; readonly lineId: string }
  | {
      readonly type: "MOVE_LINE";
      readonly groupId: string;
      readonly lineId: string;
      readonly direction: "up" | "down";
    }
  | { readonly type: "CONFIRM_LINE_ESTIMATE"; readonly groupId: string; readonly lineId: string }
  | { readonly type: "CONFIRM_SERVINGS_ESTIMATE" }
  | { readonly type: "CONFIRM_TIMES_ESTIMATE" }
  | { readonly type: "CONFIRM_ALL_ESTIMATES" }
  | {
      readonly type: "INSERT_PARSED_LINES";
      readonly pasteFallback?: boolean;
      readonly groupId: string;
      readonly lines: readonly ParsedInsertLine[];
    }
  | { readonly type: "ADD_STEP" }
  | { readonly type: "UPDATE_STEP"; readonly stepId: string; readonly patch: EditorStepPatch }
  | { readonly type: "SET_STEP_DURATION_SEC"; readonly stepId: string; readonly seconds: number }
  | { readonly type: "REMOVE_STEP"; readonly stepId: string }
  | { readonly type: "MOVE_STEP"; readonly stepId: string; readonly direction: "up" | "down" }
  | { readonly type: "TOGGLE_TAG"; readonly tagId: string }
  | { readonly type: "ADD_TAG"; readonly tagId: string }
  | { readonly type: "TOGGLE_COLLECTION"; readonly collectionId: string }
  | { readonly type: "UNDO" }
  | { readonly type: "RESET"; readonly initial: EditorInitialValue };

type QuantityErrorCode = "invalid_quantity" | "invalid_range";

export type ParsedQuantityResult =
  | {
      readonly ok: true;
      readonly min: number | null;
      readonly max: number | null;
      readonly estimatedHint: boolean;
    }
  | { readonly ok: false; readonly error: QuantityErrorCode };

export interface EditorValidationErrors {
  readonly title?: "titleRequired" | "titleTooLong";
  readonly description?: "descriptionTooLong";
  readonly cuisine?: "cuisineTooLong";
  readonly yieldLabel?: "yieldTooLong";
  readonly servings?: "invalidServings";
  readonly prepMin?: "invalidMinutes";
  readonly cookMin?: "invalidMinutes";
  readonly totalMin?: "invalidMinutes";
  readonly sourceUrl?: "invalidSourceUrl";
  readonly sourceAuthor?: "authorTooLong";
  readonly groupsLimit?: "groupsTooMany";
  readonly stepsLimit?: "stepsTooMany";
  readonly tagsLimit?: "tagsTooMany";
  readonly collectionsLimit?: "collectionsTooMany";
  readonly groups: Readonly<
    Record<
      string,
      {
        readonly title?: "groupTitleTooLong";
        readonly linesLimit?: "linesTooMany";
      }
    >
  >;
  readonly lines: Readonly<
    Record<
      string,
      {
        readonly quantity?: "invalidQuantity" | "invalidRange";
        readonly name?: "missingIngredientName" | "ingredientNameTooLong";
        readonly note?: "noteTooLong";
        readonly unitRaw?: "unitRawTooLong";
        readonly packSize?: "invalidPackSize" | "packUnitNeedsSize";
      }
    >
  >;
  readonly steps: Readonly<
    Record<
      string,
      {
        readonly sectionTitle?: "sectionTitleTooLong";
        readonly text?: "missingStepText" | "stepTextTooLong";
        readonly duration?: "invalidStepDuration";
      }
    >
  >;
}

export interface EditorSubmitPayload {
  readonly write: RecipeWrite;
  readonly patch: RecipePatch | null;
  readonly tagIds: readonly string[];
  readonly collectionIds: readonly string[];
  readonly version: number | null;
}

export type EditorSerializeResult =
  | { readonly ok: true; readonly payload: EditorSubmitPayload }
  | { readonly ok: false; readonly errors: EditorValidationErrors };

const MAX_UNDO = 20;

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

const round4 = (n: number): number => Math.round(n * 10000) / 10000;

const stripEstimatePrefix = (raw: string): string => raw.replace(/^\s*[≈~]\s*/, "");

const parseSingleNumberToken = (raw: string): number | null => {
  const s = raw.trim();
  if (s === "") return null;

  // Mixed unicode fraction: "1½" or "1 ½"
  const mixedUnicodeRe = new RegExp(`^(\\d+)\\s*([${UNICODE_FRACTION_CHARS}])$`, "u");
  const mixedUnicode = mixedUnicodeRe.exec(s);
  if (mixedUnicode !== null) {
    const whole = Number(mixedUnicode[1]);
    const frac = UNICODE_FRACTIONS[mixedUnicode[2] ?? ""];
    if (frac !== undefined) return round4(whole + frac);
  }

  // Standalone unicode fraction: "½"
  if (s.length === 1) {
    const frac = UNICODE_FRACTIONS[s];
    if (frac !== undefined) return round4(frac);
  }

  // Mixed slash fraction: "1 1/2"
  const mixedSlash = /^(\d+)\s+(\d+)\s*\/\s*(\d+)$/.exec(s);
  if (mixedSlash !== null) {
    const whole = Number(mixedSlash[1]);
    const num = Number(mixedSlash[2]);
    const den = Number(mixedSlash[3]);
    if (den > 0) {
      const value = round4(whole + num / den);
      return value > 0 ? value : null;
    }
    return null;
  }

  // Simple slash fraction: "3/4"
  const simpleSlash = /^(\d+)\s*\/\s*(\d+)$/.exec(s);
  if (simpleSlash !== null) {
    const num = Number(simpleSlash[1]);
    const den = Number(simpleSlash[2]);
    if (den > 0 && num > 0) return round4(num / den);
    return null;
  }

  // Integer or decimal with comma or dot: "200", "1,5", "1.5"
  if (/^\d+(?:[.,]\d+)?$/.test(s)) {
    const value = Number(s.replace(",", "."));
    if (Number.isFinite(value) && value > 0) return round4(value);
  }

  return null;
};

/** Parses transient quantity input strings like `"1,5"`, `"½"`, `"1 1/2"`, or `"2-3"`. */
export const parseQuantityInput = (raw: string): ParsedQuantityResult => {
  let s = raw.trim().replace(/\s+/g, " ");
  if (s === "") return { ok: true, min: null, max: null, estimatedHint: false };

  let estimatedHint = false;
  if (s.startsWith("≈") || s.startsWith("~")) {
    estimatedHint = true;
    s = s.slice(1).trim();
    if (s === "") return { ok: false, error: "invalid_quantity" };
  }

  const single = parseSingleNumberToken(s);
  if (single !== null) {
    return { ok: true, min: single, max: null, estimatedHint };
  }

  const rangeSplit = /^(.+?)\s*(?:[-–—]|(?:\s+(?:[àa]|to)\s+))\s*(.+)$/iu.exec(s);
  if (rangeSplit !== null) {
    const left = parseSingleNumberToken(rangeSplit[1] ?? "");
    const right = parseSingleNumberToken(rangeSplit[2] ?? "");
    if (left !== null && right !== null) {
      if (right < left) return { ok: false, error: "invalid_range" };
      return {
        ok: true,
        min: left,
        max: right === left ? null : right,
        estimatedHint,
      };
    }
  }

  return { ok: false, error: "invalid_quantity" };
};

const parsePositiveNumberInput = (raw: string): number | null | "invalid" => {
  const s = raw.trim();
  if (s === "") return null;
  if (!/^\d+(?:[.,]\d+)?$/.test(s)) return "invalid";
  const value = Number(s.replace(",", "."));
  if (!Number.isFinite(value) || value <= 0) return "invalid";
  return round4(value);
};

const parseOptionalIntInput = (raw: string, min: number): number | null | "invalid" => {
  const s = raw.trim();
  if (s === "") return null;
  if (!/^\d+$/.test(s)) return "invalid";
  const value = Number(s);
  if (!Number.isSafeInteger(value) || value < min) return "invalid";
  return value;
};

const formatFrenchDecimal = (value: number): string => String(round4(value)).replace(".", ",");

export const formatQuantityForInput = (min: number | null, max: number | null): string => {
  if (min === null) return "";
  const minText = formatFrenchDecimal(min);
  if (max === null || max === min) return minText;
  return `${minText}-${formatFrenchDecimal(max)}`;
};

const formatDurationSecForInput = (seconds: number | null): string => {
  if (seconds === null || seconds <= 0) return "";
  const mins = Math.round((seconds / 60) * 100) / 100;
  return String(mins).replace(".", ",");
};

const makeBlankLine = (localId: string): EditorLine => ({
  localId,
  serverKey: undefined,
  quantityText: "",
  unitId: null,
  unitRaw: null,
  nameText: "",
  note: "",
  optional: false,
  packSizeText: "",
  packUnitId: null,
  qtyOrigin: "unspecified",
  ingredientId: null,
  matchStatus: "unmatched",
  matchConfidence: null,
  matchedLabel: null,
  candidates: [],
  rawTextOrigin: null,
  rawTextDirty: true,
});

const makeBlankStep = (localId: string): EditorStep => ({
  localId,
  serverKey: undefined,
  sectionTitle: "",
  text: "",
  durationMinText: "",
});

const makeBlankGroup = (groupLocalId: string, firstLineLocalId: string): EditorGroup => ({
  localId: groupLocalId,
  serverKey: undefined,
  title: "",
  lines: [makeBlankLine(firstLineLocalId)],
});

export const isLineBlank = (line: EditorLine): boolean =>
  line.nameText.trim() === "" &&
  line.quantityText.trim() === "" &&
  line.note.trim() === "" &&
  line.packSizeText.trim() === "" &&
  line.unitId === null &&
  (line.unitRaw === null || line.unitRaw.trim() === "");

const isStepBlank = (step: EditorStep): boolean =>
  step.text.trim() === "" && step.sectionTitle.trim() === "" && step.durationMinText.trim() === "";

const isGroupBlank = (group: EditorGroup): boolean =>
  !group.quickAdd?.trim() && group.title.trim() === "" && group.lines.every(isLineBlank);

const buildStateFromDraft = (
  draft: EditorInitialDraft,
  defaultOrigin: RecipeOrigin,
): EditorState => {
  let seq = 1;
  const alloc = (prefix: string, serverKey?: string): string => {
    if (serverKey !== undefined) return serverKey;
    const id = `local-${prefix}-${seq}`;
    seq += 1;
    return id;
  };

  const groups: EditorGroup[] =
    draft.groups && draft.groups.length > 0
      ? draft.groups.map((group) => ({
          localId: alloc("group", group.key),
          serverKey: group.key,
          title: group.title ?? "",
          lines:
            group.lines.length > 0
              ? group.lines.map((line) => ({
                  localId: alloc("line", line.key),
                  serverKey: line.key,
                  quantityText: formatQuantityForInput(
                    line.quantityMin ?? null,
                    line.quantityMax ?? null,
                  ),
                  unitId: line.unitId ?? null,
                  unitRaw: line.unitRaw ?? null,
                  nameText: line.nameText,
                  note: line.note ?? "",
                  optional: line.optional ?? false,
                  packSizeText:
                    line.packSize !== null && line.packSize !== undefined
                      ? formatFrenchDecimal(line.packSize)
                      : "",
                  packUnitId: line.packUnitId ?? null,
                  qtyOrigin: line.qtyOrigin ?? (line.quantityMin ? "source" : "unspecified"),
                  ingredientId: line.ingredientId ?? null,
                  matchStatus: line.matchStatus ?? "unmatched",
                  matchConfidence: line.matchConfidence ?? null,
                  matchedLabel: line.matchedLabel ?? null,
                  candidates: line.candidates ?? [],
                  rawTextOrigin: line.rawText,
                  rawTextDirty: false,
                }))
              : [makeBlankLine(alloc("line"))],
        }))
      : [makeBlankGroup(alloc("group"), alloc("line"))];

  const steps: EditorStep[] =
    draft.steps && draft.steps.length > 0
      ? draft.steps.map((step) => ({
          localId: alloc("step", step.key),
          serverKey: step.key,
          sectionTitle: step.sectionTitle ?? "",
          text: step.text,
          durationMinText: formatDurationSecForInput(step.durationSec ?? null),
        }))
      : [makeBlankStep(alloc("step"))];

  return {
    nextLocalSeq: seq,
    version: draft.version ?? null,
    origin: draft.origin ?? defaultOrigin,
    imageAssetId: draft.imageAssetId ?? null,
    imageThumbhash: draft.imageThumbhash ?? null,
    title: draft.title ?? "",
    description: draft.description ?? "",
    language: draft.language ?? "fr",
    cuisine: draft.cuisine ?? "",
    servingsText:
      draft.servings !== null && draft.servings !== undefined ? String(draft.servings) : "",
    servingsEstimated: draft.servingsEstimated ?? false,
    yieldLabel: draft.yieldLabel ?? "",
    prepMinText:
      draft.times?.prepMin !== null && draft.times?.prepMin !== undefined
        ? String(draft.times.prepMin)
        : "",
    cookMinText:
      draft.times?.cookMin !== null && draft.times?.cookMin !== undefined
        ? String(draft.times.cookMin)
        : "",
    totalMinText:
      draft.times?.totalMin !== null && draft.times?.totalMin !== undefined
        ? String(draft.times.totalMin)
        : "",
    timesEstimated: draft.timesEstimated ?? false,
    groups,
    steps,
    sourceKind: draft.source?.kind ?? null,
    sourceUrl: draft.source?.url ?? "",
    sourceAuthor: draft.source?.author ?? "",
    tagIds: [...(draft.tagIds ?? [])],
    collectionIds: [...(draft.collectionIds ?? [])],
    undoStack: [],
    dirty: false,
  };
};

export const createInitialEditorState = (initial: EditorInitialValue): EditorState => {
  if (initial.kind === "blank") {
    return buildStateFromDraft({}, "manual");
  }
  if (initial.kind === "draft") {
    return buildStateFromDraft(initial.draft, "captured");
  }
  const r = initial.recipe;
  return buildStateFromDraft(
    {
      title: r.title,
      description: r.description,
      language: r.language,
      cuisine: r.cuisine,
      servings: r.servings,
      servingsEstimated: r.servingsEstimated,
      yieldLabel: r.yieldLabel,
      times: r.times,
      timesEstimated: r.timesEstimated,
      groups: r.groups,
      steps: r.steps,
      source: r.source,
      origin: r.origin,
      imageAssetId: r.imageAssetId,
      imageThumbhash: r.imageThumbhash ?? null,
      tagIds: r.tags.map((t) => t.id),
      collectionIds: r.collections.map((c) => c.id),
      version: r.version,
    },
    r.origin,
  );
};

export const parsedMatchToInsertLine = (
  item: ParsedIngredientMatch | ParsedIngredientLine,
): ParsedInsertLine => {
  const isMatched = "candidates" in item;
  const bestCandidate = isMatched
    ? item.candidates.find((c) => c.id === item.bestMatchId)
    : undefined;
  return {
    quantityText: formatQuantityForInput(item.quantityMin, item.quantityMax),
    unitId: item.unitId,
    unitRaw: item.unitRaw,
    nameText: item.nameText,
    note: item.note ?? "",
    optional: item.optional,
    packSizeText: item.packSize !== null ? formatFrenchDecimal(item.packSize) : "",
    packUnitId: item.packUnitId,
    qtyOrigin: item.qtyOrigin,
    ingredientId: isMatched ? item.bestMatchId : null,
    matchStatus: isMatched ? item.matchStatus : "unmatched",
    matchConfidence: bestCandidate?.score ?? null,
    matchedLabel: bestCandidate?.label ?? null,
    candidates: isMatched ? item.candidates : [],
    rawTextOrigin: item.rawText,
  };
};

const moveItem = <T>(
  items: readonly T[],
  index: number,
  direction: "up" | "down",
): readonly T[] => {
  const target = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || target < 0 || target >= items.length) return items;
  const next = [...items];
  const current = next[index];
  const swapped = next[target];
  if (current === undefined || swapped === undefined) return items;
  next[index] = swapped;
  next[target] = current;
  return next;
};

const pushUndoEntry = (
  stack: readonly EditorUndoEntry[],
  entry: EditorUndoEntry,
): readonly EditorUndoEntry[] => {
  const next = [...stack, entry];
  return next.length > MAX_UNDO ? next.slice(next.length - MAX_UNDO) : next;
};

const insertAtIndex = <T>(items: readonly T[], item: T, index: number): readonly T[] => {
  const clamped = Math.max(0, Math.min(index, items.length));
  return [...items.slice(0, clamped), item, ...items.slice(clamped)];
};

const normalizeNameForMatch = (value: string): string => value.trim().toLowerCase();

const confirmLineEstimate = (line: EditorLine): EditorLine => {
  const cleanedQty = stripEstimatePrefix(line.quantityText);
  return {
    ...line,
    quantityText: cleanedQty,
    qtyOrigin: cleanedQty.trim() === "" ? "unspecified" : "source",
  };
};

export const editorReducer = (state: EditorState, action: EditorAction): EditorState => {
  switch (action.type) {
    case "SET_META":
      return { ...state, ...action.patch, dirty: true };

    case "SET_QUICK_ADD":
      return {
        ...state,
        dirty: true,
        groups: state.groups.map((group) =>
          group.localId === action.groupId ? { ...group, quickAdd: action.text } : group,
        ),
      };
    case "COMMIT_QUICK_ADD": {
      let next = state;
      for (const group of state.groups) {
        if (action.groupId !== undefined && action.groupId !== group.localId) continue;
        const text = group.quickAdd?.trim();
        if (!text) continue;
        const lines = text
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
          .map((line) =>
            parsedMatchToInsertLine(
              parseIngredientLine(line, {
                language: state.language,
                units: action.units.length > 0 ? action.units : undefined,
              }),
            ),
          );
        next = editorReducer(next, { type: "INSERT_PARSED_LINES", groupId: group.localId, lines });
        next = editorReducer(next, { type: "SET_QUICK_ADD", groupId: group.localId, text: "" });
      }
      return next;
    }
    case "ADD_GROUP": {
      const groupId = `local-group-${state.nextLocalSeq}`;
      const lineId = `local-line-${state.nextLocalSeq + 1}`;
      return {
        ...state,
        nextLocalSeq: state.nextLocalSeq + 2,
        groups: [...state.groups, makeBlankGroup(groupId, lineId)],
        dirty: true,
      };
    }

    case "UPDATE_GROUP_TITLE":
      return {
        ...state,
        groups: state.groups.map((g) =>
          g.localId === action.groupId ? { ...g, title: action.title } : g,
        ),
        dirty: true,
      };

    case "REMOVE_GROUP": {
      const index = state.groups.findIndex((g) => g.localId === action.groupId);
      const removed = index === -1 ? undefined : state.groups[index];
      if (removed === undefined) return state;

      const remaining = state.groups.filter((g) => g.localId !== action.groupId);
      if (remaining.length === 0) {
        const blankGroupId = `local-group-${state.nextLocalSeq}`;
        const blankLineId = `local-line-${state.nextLocalSeq + 1}`;
        const undoStack = pushUndoEntry(state.undoStack, {
          kind: "group",
          item: removed,
          index,
          replacedBlankGroupId: blankGroupId,
        });
        return {
          ...state,
          nextLocalSeq: state.nextLocalSeq + 2,
          groups: [makeBlankGroup(blankGroupId, blankLineId)],
          undoStack,
          dirty: true,
        };
      }
      const undoStack = pushUndoEntry(state.undoStack, {
        kind: "group",
        item: removed,
        index,
        replacedBlankGroupId: null,
      });
      return { ...state, groups: remaining, undoStack, dirty: true };
    }

    case "MOVE_GROUP": {
      const idx = state.groups.findIndex((g) => g.localId === action.groupId);
      if (idx === -1) return state;
      return {
        ...state,
        groups: moveItem(state.groups, idx, action.direction),
        dirty: true,
      };
    }

    case "ADD_LINE": {
      const lineId = `local-line-${state.nextLocalSeq}`;
      return {
        ...state,
        nextLocalSeq: state.nextLocalSeq + 1,
        groups: state.groups.map((g) =>
          g.localId === action.groupId ? { ...g, lines: [...g.lines, makeBlankLine(lineId)] } : g,
        ),
        dirty: true,
      };
    }

    case "UPDATE_LINE":
      return {
        ...state,
        groups: state.groups.map((g) =>
          g.localId !== action.groupId
            ? g
            : {
                ...g,
                lines: g.lines.map((line) => {
                  if (line.localId !== action.lineId) return line;
                  const materialRename =
                    action.patch.nameText !== undefined &&
                    normalizeNameForMatch(line.nameText) !==
                      normalizeNameForMatch(action.patch.nameText) &&
                    action.patch.ingredientId === undefined &&
                    action.patch.matchStatus === undefined;

                  const clearedMatch: Partial<EditorLine> = materialRename
                    ? {
                        ingredientId: null,
                        matchConfidence: null,
                        matchedLabel: null,
                        candidates: [],
                        matchStatus: "unmatched",
                      }
                    : {};

                  return {
                    ...line,
                    ...clearedMatch,
                    ...action.patch,
                    rawTextDirty: true,
                  };
                }),
              },
        ),
        dirty: true,
      };

    case "REMOVE_LINE": {
      const targetGroup = state.groups.find((g) => g.localId === action.groupId);
      if (targetGroup === undefined) return state;
      const index = targetGroup.lines.findIndex((l) => l.localId === action.lineId);
      const removed = index === -1 ? undefined : targetGroup.lines[index];
      if (removed === undefined) return state;

      let nextSeq = state.nextLocalSeq;
      let replacedBlankLineId: string | null = null;
      const groups = state.groups.map((g) => {
        if (g.localId !== action.groupId) return g;
        const filtered = g.lines.filter((line) => line.localId !== action.lineId);
        if (filtered.length === 0) {
          const blankId = `local-line-${nextSeq}`;
          nextSeq += 1;
          replacedBlankLineId = blankId;
          return { ...g, lines: [makeBlankLine(blankId)] };
        }
        return { ...g, lines: filtered };
      });
      const undoStack = pushUndoEntry(state.undoStack, {
        kind: "line",
        groupId: action.groupId,
        item: removed,
        index,
        replacedBlankLineId,
      });
      return { ...state, nextLocalSeq: nextSeq, groups, undoStack, dirty: true };
    }

    case "MOVE_LINE":
      return {
        ...state,
        groups: state.groups.map((g) => {
          if (g.localId !== action.groupId) return g;
          const idx = g.lines.findIndex((line) => line.localId === action.lineId);
          if (idx === -1) return g;
          return { ...g, lines: moveItem(g.lines, idx, action.direction) };
        }),
        dirty: true,
      };

    case "CONFIRM_LINE_ESTIMATE":
      return {
        ...state,
        groups: state.groups.map((g) =>
          g.localId !== action.groupId
            ? g
            : {
                ...g,
                lines: g.lines.map((line) =>
                  line.localId !== action.lineId ? line : confirmLineEstimate(line),
                ),
              },
        ),
        dirty: true,
      };

    case "CONFIRM_SERVINGS_ESTIMATE":
      return { ...state, servingsEstimated: false, dirty: true };

    case "CONFIRM_TIMES_ESTIMATE":
      return { ...state, timesEstimated: false, dirty: true };

    case "CONFIRM_ALL_ESTIMATES":
      return {
        ...state,
        servingsEstimated: false,
        timesEstimated: false,
        groups: state.groups.map((g) => ({
          ...g,
          lines: g.lines.map((line) =>
            line.qtyOrigin === "estimated" ? confirmLineEstimate(line) : line,
          ),
        })),
        dirty: true,
      };

    case "INSERT_PARSED_LINES": {
      if (action.lines.length === 0) return state;
      let nextSeq = state.nextLocalSeq;
      const created: EditorLine[] = action.lines.map((item) => {
        const localId = `local-line-${nextSeq}`;
        nextSeq += 1;
        return {
          ...item,
          localId,
          serverKey: undefined,
          rawTextDirty: false,
        };
      });
      const targetExists = state.groups.some((g) => g.localId === action.groupId);
      const targetId = targetExists ? action.groupId : state.groups[0]?.localId;
      if (targetId === undefined) {
        const groupId = `local-group-${nextSeq}`;
        nextSeq += 1;
        return {
          ...state,
          nextLocalSeq: nextSeq,
          groups: [{ localId: groupId, serverKey: undefined, title: "", lines: created }],
          dirty: true,
        };
      }
      const existing = state.groups.find((g) => g.localId === targetId)?.lines;
      const placeholder =
        existing?.length === 1 && existing[0] && isLineBlank(existing[0]) ? existing[0] : null;
      return {
        ...state,
        nextLocalSeq: nextSeq,
        undoStack: pushUndoEntry(state.undoStack, {
          kind: "insert",
          pasteFallback: action.pasteFallback ?? null,
          lineIds: created.map((line) => line.localId),
          placeholder,
        }),
        groups: state.groups.map((g) => {
          if (g.localId !== targetId) return g;
          return {
            ...g,
            lines: placeholder ? created : [...g.lines, ...created],
          };
        }),
        dirty: true,
      };
    }

    case "ADD_STEP": {
      const stepId = `local-step-${state.nextLocalSeq}`;
      return {
        ...state,
        nextLocalSeq: state.nextLocalSeq + 1,
        steps: [...state.steps, makeBlankStep(stepId)],
        dirty: true,
      };
    }

    case "UPDATE_STEP":
      return {
        ...state,
        steps: state.steps.map((s) =>
          s.localId === action.stepId ? { ...s, ...action.patch } : s,
        ),
        dirty: true,
      };

    case "SET_STEP_DURATION_SEC":
      return {
        ...state,
        steps: state.steps.map((s) =>
          s.localId === action.stepId
            ? { ...s, durationMinText: formatDurationSecForInput(action.seconds) }
            : s,
        ),
        dirty: true,
      };

    case "REMOVE_STEP": {
      const index = state.steps.findIndex((s) => s.localId === action.stepId);
      const removed = index === -1 ? undefined : state.steps[index];
      if (removed === undefined) return state;

      const filtered = state.steps.filter((s) => s.localId !== action.stepId);
      if (filtered.length === 0) {
        const blankStepId = `local-step-${state.nextLocalSeq}`;
        const undoStack = pushUndoEntry(state.undoStack, {
          kind: "step",
          item: removed,
          index,
          replacedBlankStepId: blankStepId,
        });
        return {
          ...state,
          nextLocalSeq: state.nextLocalSeq + 1,
          steps: [makeBlankStep(blankStepId)],
          undoStack,
          dirty: true,
        };
      }
      const undoStack = pushUndoEntry(state.undoStack, {
        kind: "step",
        item: removed,
        index,
        replacedBlankStepId: null,
      });
      return { ...state, steps: filtered, undoStack, dirty: true };
    }

    case "MOVE_STEP": {
      const idx = state.steps.findIndex((s) => s.localId === action.stepId);
      if (idx === -1) return state;
      return {
        ...state,
        steps: moveItem(state.steps, idx, action.direction),
        dirty: true,
      };
    }

    case "TOGGLE_TAG": {
      const exists = state.tagIds.includes(action.tagId);
      return {
        ...state,
        tagIds: exists
          ? state.tagIds.filter((id) => id !== action.tagId)
          : [...state.tagIds, action.tagId],
        dirty: true,
      };
    }

    case "ADD_TAG": {
      if (state.tagIds.includes(action.tagId)) return state;
      return { ...state, tagIds: [...state.tagIds, action.tagId], dirty: true };
    }

    case "TOGGLE_COLLECTION": {
      const exists = state.collectionIds.includes(action.collectionId);
      return {
        ...state,
        collectionIds: exists
          ? state.collectionIds.filter((id) => id !== action.collectionId)
          : [...state.collectionIds, action.collectionId],
        dirty: true,
      };
    }

    case "UNDO": {
      const top = state.undoStack[state.undoStack.length - 1];
      if (top === undefined) return state;
      const nextUndoStack = state.undoStack.slice(0, -1);

      if (top.kind === "insert") {
        const inserted = new Set(top.lineIds);
        return {
          ...state,
          undoStack: nextUndoStack,
          groups: state.groups.map((group) => {
            const remaining = group.lines.filter((line) => !inserted.has(line.localId));
            if (remaining.length === group.lines.length) return group;
            return {
              ...group,
              lines: remaining.length === 0 && top.placeholder ? [top.placeholder] : remaining,
            };
          }),
          dirty: true,
        };
      }
      if (top.kind === "line") {
        const targetGroupId = state.groups.some((g) => g.localId === top.groupId)
          ? top.groupId
          : state.groups[0]?.localId;
        if (targetGroupId === undefined) {
          return { ...state, undoStack: nextUndoStack, dirty: true };
        }
        return {
          ...state,
          groups: state.groups.map((g) => {
            if (g.localId !== targetGroupId) return g;
            if (g.lines.some((l) => l.localId === top.item.localId)) return g;
            const onlyReplacedBlank =
              top.replacedBlankLineId !== null &&
              g.lines.length === 1 &&
              g.lines[0]?.localId === top.replacedBlankLineId &&
              isLineBlank(g.lines[0]);
            return {
              ...g,
              lines: onlyReplacedBlank ? [top.item] : insertAtIndex(g.lines, top.item, top.index),
            };
          }),
          undoStack: nextUndoStack,
          dirty: true,
        };
      }

      if (top.kind === "step") {
        if (state.steps.some((s) => s.localId === top.item.localId)) {
          return { ...state, undoStack: nextUndoStack, dirty: true };
        }
        const onlyReplacedBlank =
          top.replacedBlankStepId !== null &&
          state.steps.length === 1 &&
          state.steps[0]?.localId === top.replacedBlankStepId &&
          isStepBlank(state.steps[0]);
        return {
          ...state,
          steps: onlyReplacedBlank ? [top.item] : insertAtIndex(state.steps, top.item, top.index),
          undoStack: nextUndoStack,
          dirty: true,
        };
      }

      if (state.groups.some((g) => g.localId === top.item.localId)) {
        return { ...state, undoStack: nextUndoStack, dirty: true };
      }
      const onlyReplacedBlank =
        top.replacedBlankGroupId !== null &&
        state.groups.length === 1 &&
        state.groups[0]?.localId === top.replacedBlankGroupId &&
        isGroupBlank(state.groups[0]);
      return {
        ...state,
        groups: onlyReplacedBlank ? [top.item] : insertAtIndex(state.groups, top.item, top.index),
        undoStack: nextUndoStack,
        dirty: true,
      };
    }

    case "RESET":
      return createInitialEditorState(action.initial);
  }
};

const synthesizeRawText = (line: EditorLine, language: string): string => {
  const parts: string[] = [];
  const qty = stripEstimatePrefix(line.quantityText).trim();
  const packSize = line.packSizeText.trim();
  if (qty !== "") {
    if (packSize !== "") {
      const packUnit = line.packUnitId ?? "";
      parts.push(`${qty} × ${packSize}${packUnit ? ` ${packUnit}` : ""}`);
    } else {
      parts.push(qty);
    }
  }
  const unit = line.unitId ?? line.unitRaw?.trim() ?? "";
  if (unit !== "") parts.push(unit);
  const name = line.nameText.trim();
  if (name !== "") parts.push(name);
  const base = parts.join(" ");
  const note = line.note.trim();
  const withNote = note !== "" ? `${base}, ${note}` : base;
  const optWord = language.split("-")[0]?.toLowerCase() === "en" ? "optional" : "facultatif";
  const full = line.optional ? `${withNote} (${optWord})` : withNote;
  return full.slice(0, 500);
};

/** Validates all contract bounds and converts `EditorState` into `RecipeWrite` / `RecipePatch`. */
export const buildEditorSubmitPayload = (state: EditorState): EditorSerializeResult => {
  const groupErrors: Record<
    string,
    {
      title?: "groupTitleTooLong";
      linesLimit?: "linesTooMany";
    }
  > = {};
  const lineErrors: Record<
    string,
    {
      quantity?: "invalidQuantity" | "invalidRange";
      name?: "missingIngredientName" | "ingredientNameTooLong";
      note?: "noteTooLong";
      unitRaw?: "unitRawTooLong";
      packSize?: "invalidPackSize" | "packUnitNeedsSize";
    }
  > = {};
  const stepErrors: Record<
    string,
    {
      sectionTitle?: "sectionTitleTooLong";
      text?: "missingStepText" | "stepTextTooLong";
      duration?: "invalidStepDuration";
    }
  > = {};

  let titleError: EditorValidationErrors["title"];
  const title = state.title.trim();
  if (title === "") titleError = "titleRequired";
  else if (title.length > MAX_TITLE_LEN) titleError = "titleTooLong";

  const descriptionTrimmed = state.description.trim();
  const descriptionError: EditorValidationErrors["description"] =
    descriptionTrimmed.length > MAX_DESCRIPTION_LEN ? "descriptionTooLong" : undefined;

  const cuisineTrimmed = state.cuisine.trim();
  const cuisineError: EditorValidationErrors["cuisine"] =
    cuisineTrimmed.length > MAX_CUISINE_LEN ? "cuisineTooLong" : undefined;

  const yieldTrimmed = state.yieldLabel.trim();
  const yieldError: EditorValidationErrors["yieldLabel"] =
    yieldTrimmed.length > MAX_YIELD_LEN ? "yieldTooLong" : undefined;

  const authorTrimmed = state.sourceAuthor.trim();
  const authorError: EditorValidationErrors["sourceAuthor"] =
    authorTrimmed.length > MAX_AUTHOR_LEN ? "authorTooLong" : undefined;

  let servingsError: EditorValidationErrors["servings"];
  const servingsParsed = parseOptionalIntInput(state.servingsText, 1);
  if (servingsParsed === "invalid") servingsError = "invalidServings";

  let prepError: EditorValidationErrors["prepMin"];
  const prepParsed = parseOptionalIntInput(state.prepMinText, 0);
  if (prepParsed === "invalid") prepError = "invalidMinutes";

  let cookError: EditorValidationErrors["cookMin"];
  const cookParsed = parseOptionalIntInput(state.cookMinText, 0);
  if (cookParsed === "invalid") cookError = "invalidMinutes";

  let totalError: EditorValidationErrors["totalMin"];
  const totalParsed = parseOptionalIntInput(state.totalMinText, 0);
  if (totalParsed === "invalid") totalError = "invalidMinutes";

  let sourceUrlError: EditorValidationErrors["sourceUrl"];
  const sourceUrlTrimmed = state.sourceUrl.trim();
  if (sourceUrlTrimmed !== "" && !isSafeHttpUrl(sourceUrlTrimmed)) {
    sourceUrlError = "invalidSourceUrl";
  }

  const tagsLimitError: EditorValidationErrors["tagsLimit"] =
    state.tagIds.length > MAX_TAGS_COUNT ? "tagsTooMany" : undefined;
  const collectionsLimitError: EditorValidationErrors["collectionsLimit"] =
    state.collectionIds.length > MAX_COLLECTIONS_COUNT ? "collectionsTooMany" : undefined;

  const serializedGroups: GroupInput[] = [];
  for (const group of state.groups) {
    const gErr: { title?: "groupTitleTooLong"; linesLimit?: "linesTooMany" } = {};
    const groupTitleRaw = group.title.trim();
    if (groupTitleRaw.length > MAX_GROUP_TITLE_LEN) {
      gErr.title = "groupTitleTooLong";
    }

    const serializedLines: LineInput[] = [];
    for (const line of group.lines) {
      if (isLineBlank(line)) continue;
      const err: {
        quantity?: "invalidQuantity" | "invalidRange";
        name?: "missingIngredientName" | "ingredientNameTooLong";
        note?: "noteTooLong";
        unitRaw?: "unitRawTooLong";
        packSize?: "invalidPackSize" | "packUnitNeedsSize";
      } = {};

      const name = line.nameText.trim();
      if (name === "") err.name = "missingIngredientName";
      else if (name.length > MAX_LINE_NAME_LEN) err.name = "ingredientNameTooLong";

      const noteTrimmed = line.note.trim();
      if (noteTrimmed.length > MAX_LINE_NOTE_LEN) err.note = "noteTooLong";

      const unitRawTrimmed = line.unitId === null ? line.unitRaw?.trim() || null : null;
      if (unitRawTrimmed !== null && unitRawTrimmed.length > MAX_UNIT_RAW_LEN) {
        err.unitRaw = "unitRawTooLong";
      }

      const qtyRes = parseQuantityInput(line.quantityText);
      if (!qtyRes.ok) {
        err.quantity = qtyRes.error === "invalid_range" ? "invalidRange" : "invalidQuantity";
      }

      const packSizeParsed = parsePositiveNumberInput(line.packSizeText);
      if (packSizeParsed === "invalid") {
        err.packSize = "invalidPackSize";
      } else if (packSizeParsed === null && line.packUnitId !== null) {
        err.packSize = "packUnitNeedsSize";
      }

      if (
        err.name !== undefined ||
        err.note !== undefined ||
        err.unitRaw !== undefined ||
        err.quantity !== undefined ||
        err.packSize !== undefined
      ) {
        lineErrors[line.localId] = err;
        continue;
      }

      const quantityMin = qtyRes.ok ? qtyRes.min : null;
      const quantityMax = qtyRes.ok ? qtyRes.max : null;
      const packSize = packSizeParsed === "invalid" ? null : packSizeParsed;

      // Trust explicit qtyOrigin state; typing "≈" does not resurrect stale estimate flags.
      const qtyOrigin: QtyOrigin =
        quantityMin === null
          ? "unspecified"
          : line.qtyOrigin === "estimated"
            ? "estimated"
            : "source";

      const rawText =
        !line.rawTextDirty && line.rawTextOrigin !== null && line.rawTextOrigin.trim() !== ""
          ? line.rawTextOrigin.trim().slice(0, 500)
          : synthesizeRawText(line, state.language);

      const linePayload: LineInput = {
        ...(line.serverKey !== undefined ? { key: line.serverKey } : {}),
        rawText: rawText === "" ? name : rawText,
        nameText: name,
        note: noteTrimmed === "" ? null : noteTrimmed,
        quantityMin,
        quantityMax,
        unitId: line.unitId,
        unitRaw: unitRawTrimmed,
        packSize,
        packUnitId: packSize === null ? null : line.packUnitId,
        qtyOrigin,
        optional: line.optional,
        ingredientId: line.ingredientId,
        matchStatus: line.matchStatus,
        matchConfidence: line.matchConfidence,
      };
      serializedLines.push(linePayload);
    }

    if (serializedLines.length > MAX_LINES_PER_GROUP) {
      gErr.linesLimit = "linesTooMany";
    }
    if (gErr.title !== undefined || gErr.linesLimit !== undefined) {
      groupErrors[group.localId] = gErr;
    }

    const groupTitle = groupTitleRaw === "" ? null : groupTitleRaw;
    if (serializedLines.length > 0 || groupTitle !== null) {
      serializedGroups.push({
        ...(group.serverKey !== undefined ? { key: group.serverKey } : {}),
        title: groupTitle,
        lines: serializedLines,
      });
    }
  }

  const groupsLimitError: EditorValidationErrors["groupsLimit"] =
    serializedGroups.length > MAX_GROUPS_COUNT ? "groupsTooMany" : undefined;

  const serializedSteps: StepInput[] = [];
  for (const step of state.steps) {
    if (isStepBlank(step)) continue;
    const err: {
      sectionTitle?: "sectionTitleTooLong";
      text?: "missingStepText" | "stepTextTooLong";
      duration?: "invalidStepDuration";
    } = {};

    const sectionTrimmed = step.sectionTitle.trim();
    if (sectionTrimmed.length > MAX_STEP_SECTION_LEN) {
      err.sectionTitle = "sectionTitleTooLong";
    }

    const text = step.text.trim();
    if (text === "") err.text = "missingStepText";
    else if (text.length > MAX_STEP_TEXT_LEN) err.text = "stepTextTooLong";

    let durationSec: number | null = null;
    const durTrimmed = step.durationMinText.trim();
    if (durTrimmed !== "") {
      const parsedMin = parsePositiveNumberInput(durTrimmed);
      if (parsedMin === "invalid" || parsedMin === null) {
        err.duration = "invalidStepDuration";
      } else {
        durationSec = Math.round(parsedMin * 60);
      }
    }

    if (err.sectionTitle !== undefined || err.text !== undefined || err.duration !== undefined) {
      stepErrors[step.localId] = err;
      continue;
    }

    serializedSteps.push({
      ...(step.serverKey !== undefined ? { key: step.serverKey } : {}),
      sectionTitle: sectionTrimmed === "" ? null : sectionTrimmed,
      text,
      durationSec,
    });
  }

  const stepsLimitError: EditorValidationErrors["stepsLimit"] =
    serializedSteps.length > MAX_STEPS_COUNT ? "stepsTooMany" : undefined;

  const hasErrors =
    titleError !== undefined ||
    descriptionError !== undefined ||
    cuisineError !== undefined ||
    yieldError !== undefined ||
    servingsError !== undefined ||
    prepError !== undefined ||
    cookError !== undefined ||
    totalError !== undefined ||
    sourceUrlError !== undefined ||
    authorError !== undefined ||
    groupsLimitError !== undefined ||
    stepsLimitError !== undefined ||
    tagsLimitError !== undefined ||
    collectionsLimitError !== undefined ||
    Object.keys(groupErrors).length > 0 ||
    Object.keys(lineErrors).length > 0 ||
    Object.keys(stepErrors).length > 0;

  if (hasErrors) {
    return {
      ok: false,
      errors: {
        ...(titleError !== undefined ? { title: titleError } : {}),
        ...(descriptionError !== undefined ? { description: descriptionError } : {}),
        ...(cuisineError !== undefined ? { cuisine: cuisineError } : {}),
        ...(yieldError !== undefined ? { yieldLabel: yieldError } : {}),
        ...(servingsError !== undefined ? { servings: servingsError } : {}),
        ...(prepError !== undefined ? { prepMin: prepError } : {}),
        ...(cookError !== undefined ? { cookMin: cookError } : {}),
        ...(totalError !== undefined ? { totalMin: totalError } : {}),
        ...(sourceUrlError !== undefined ? { sourceUrl: sourceUrlError } : {}),
        ...(authorError !== undefined ? { sourceAuthor: authorError } : {}),
        ...(groupsLimitError !== undefined ? { groupsLimit: groupsLimitError } : {}),
        ...(stepsLimitError !== undefined ? { stepsLimit: stepsLimitError } : {}),
        ...(tagsLimitError !== undefined ? { tagsLimit: tagsLimitError } : {}),
        ...(collectionsLimitError !== undefined ? { collectionsLimit: collectionsLimitError } : {}),
        groups: groupErrors,
        lines: lineErrors,
        steps: stepErrors,
      },
    };
  }

  const write: RecipeWrite = {
    title,
    language: state.language.trim() || "fr",
    description: descriptionTrimmed === "" ? null : descriptionTrimmed,
    cuisine: cuisineTrimmed === "" ? null : cuisineTrimmed,
    servings: servingsParsed === "invalid" ? null : servingsParsed,
    servingsEstimated: state.servingsEstimated,
    yieldLabel: yieldTrimmed === "" ? null : yieldTrimmed,
    times: {
      prepMin: prepParsed === "invalid" ? null : prepParsed,
      cookMin: cookParsed === "invalid" ? null : cookParsed,
      totalMin: totalParsed === "invalid" ? null : totalParsed,
    },
    timesEstimated: state.timesEstimated,
    groups: serializedGroups,
    steps: serializedSteps,
    source: {
      kind: state.sourceKind,
      url: sourceUrlTrimmed === "" ? null : sourceUrlTrimmed,
      author: authorTrimmed === "" ? null : authorTrimmed,
    },
    origin: state.origin,
    imageAssetId: state.imageAssetId,
  };

  const patch: RecipePatch | null =
    state.version === null ? null : { ...write, version: state.version };

  return {
    ok: true,
    payload: {
      write,
      patch,
      tagIds: state.tagIds,
      collectionIds: state.collectionIds,
      version: state.version,
    },
  };
};
