import { detectSourceKind } from "@forkcast/core/capture";
import {
  CAPTURE_INTENTS,
  type CaptureDraft,
  type CaptureIntent,
  isSafeHttpUrl,
  type ParsedIngredientMatch,
  QTY_ORIGINS,
  RECIPE_ORIGINS,
} from "@forkcast/core/contracts";
import { extractDurationsFromText } from "@forkcast/core/domain";
import type { AiExtractedRecipe } from "../../../../infra/adapters/ai/port";

export type MatchLines = (input: {
  lines: readonly string[];
  language: string;
}) => Promise<readonly ParsedIngredientMatch[]>;

const catalogLink = (match: ParsedIngredientMatch) => ({
  ingredientId: match.bestMatchId,
  matchStatus: match.matchStatus,
  matchConfidence: match.bestMatchId === null ? null : (match.candidates[0]?.score ?? null),
});

export const enrichDraft = async (
  matchLines: MatchLines,
  draft: CaptureDraft,
): Promise<CaptureDraft> => {
  const allRawLines = draft.groups.flatMap((group) => group.lines.map((line) => line.rawText));
  if (allRawLines.length === 0) return draft;

  const matched = await matchLines({
    lines: allRawLines,
    language: draft.language,
  });

  let idx = 0;
  const groups = draft.groups.map((group) => ({
    ...group,
    lines: group.lines.map((line) => {
      const m = matched[idx++];
      if (m === undefined) return line;
      return {
        ...line,
        nameText: m.nameText || line.nameText,
        note: line.note ?? m.note,
        quantityMin: line.quantityMin ?? m.quantityMin,
        quantityMax: line.quantityMax ?? m.quantityMax,
        unitId: line.unitId ?? m.unitId,
        unitRaw: line.unitRaw ?? m.unitRaw,
        packSize: line.packSize ?? m.packSize,
        packUnitId: line.packUnitId ?? m.packUnitId,
        optional: line.optional || m.optional,
        ...catalogLink(m),
      };
    }),
  }));

  return { ...draft, groups };
};

export const aiRecipeToDraft = async (
  matchLines: MatchLines,
  extracted: AiExtractedRecipe,
  options: {
    readonly intent: CaptureIntent;
    readonly sourceUrl: string | null;
    readonly sourceAuthorFallback: string | null;
  },
): Promise<CaptureDraft> => {
  const rawGroups = extracted.groups.length > 0 ? extracted.groups : [{ title: null, lines: [] }];
  const flatLines = rawGroups.flatMap((g) => g.lines);
  const matched = await matchLines({
    lines: flatLines,
    language: extracted.language,
  });

  const uncertainLineSet = new Set(
    (extracted.uncertainLines ?? []).map((line) => line.trim().toLowerCase()),
  );

  let idx = 0;
  const groups = rawGroups.map((group) => ({
    title: group.title,
    lines: group.lines.map((rawLine) => {
      const m = matched[idx++];
      const isUncertain = uncertainLineSet.has(rawLine.trim().toLowerCase());
      if (m === undefined) {
        return {
          rawText: rawLine,
          nameText: rawLine,
          note: null,
          quantityMin: null,
          quantityMax: null,
          unitId: null,
          unitRaw: null,
          packSize: null,
          packUnitId: null,
          qtyOrigin: QTY_ORIGINS.UNSPECIFIED,
          optional: false,
          ingredientId: null,
          matchStatus: "unmatched" as const,
          matchConfidence: null,
        };
      }
      const qtyOrigin = isUncertain && m.quantityMin !== null ? QTY_ORIGINS.ESTIMATED : m.qtyOrigin;
      return {
        rawText: m.rawText,
        nameText: m.nameText,
        note: m.note,
        quantityMin: m.quantityMin,
        quantityMax: m.quantityMax,
        unitId: m.unitId,
        unitRaw: m.unitRaw,
        packSize: m.packSize,
        packUnitId: m.packUnitId,
        qtyOrigin,
        optional: m.optional,
        ...catalogLink(m),
      };
    }),
  }));

  const steps = extracted.steps.map((step) => ({
    ...step,
    durationSec: step.durationSec ?? extractDurationsFromText(step.text)[0]?.seconds ?? null,
  }));

  const safeSourceUrl =
    options.sourceUrl !== null && isSafeHttpUrl(options.sourceUrl) ? options.sourceUrl : null;
  const sourceKind = safeSourceUrl === null ? null : detectSourceKind(safeSourceUrl);

  return {
    title: extracted.title,
    language: extracted.language,
    description: extracted.description,
    cuisine: extracted.cuisine,
    servings: extracted.servings,
    servingsEstimated: extracted.servingsEstimated,
    yieldLabel: extracted.yieldLabel,
    times: {
      prepMin: extracted.prepMin,
      cookMin: extracted.cookMin,
      totalMin:
        extracted.totalMin ??
        (extracted.prepMin !== null && extracted.cookMin !== null
          ? extracted.prepMin + extracted.cookMin
          : null),
    },
    timesEstimated: extracted.timesEstimated,
    groups,
    steps,
    source: {
      kind: sourceKind,
      url: safeSourceUrl,
      author: extracted.author ?? options.sourceAuthorFallback,
    },
    origin:
      options.intent === CAPTURE_INTENTS.GENERATE
        ? RECIPE_ORIGINS.AI_GENERATED
        : RECIPE_ORIGINS.CAPTURED,
    imageAssetId: null,
    warnings: [...extracted.warnings],
    duplicateRecipeId: null,
    sourceUrl: safeSourceUrl,
  };
};

export const partialSchemaDraftToText = (draft: CaptureDraft): string => {
  const parts: string[] = [];
  if (draft.title !== "" && draft.title !== "Untitled recipe") parts.push(draft.title);
  if (draft.description !== null && draft.description.trim() !== "") parts.push(draft.description);
  const lines = draft.groups.flatMap((g) => g.lines.map((l) => `- ${l.rawText}`));
  if (lines.length > 0) parts.push(`Ingredients:\n${lines.join("\n")}`);
  if (draft.steps.length > 0) {
    parts.push(`Steps:\n${draft.steps.map((s, idx) => `${idx + 1}. ${s.text}`).join("\n")}`);
  }
  return parts.join("\n\n").trim();
};
