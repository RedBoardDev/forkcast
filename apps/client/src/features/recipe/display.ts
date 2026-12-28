import {
  getRecipe,
  type Line,
  listUnits,
  type RecipeView,
  type Unit,
} from "@forkcast/core/contracts";
import {
  extractDurationsFromText,
  formatDurationPill,
  formatQuantity,
  roundForDisplay,
  scaleLine,
  servingsFactor,
} from "@forkcast/core/domain";
import { queryOptions } from "@tanstack/react-query";
import type { ApiClient } from "../../lib/api/client";
import { strings } from "../../lib/strings";

export const recipeOptions = (api: ApiClient, id: string) =>
  queryOptions({
    queryKey: ["recipes", "detail", api.baseUrl, id],
    queryFn: () => api.call(getRecipe, { params: { id } }),
  });

export const unitsOptions = (api: ApiClient) =>
  queryOptions({
    queryKey: ["units", api.baseUrl],
    queryFn: () => api.call(listUnits),
    staleTime: Number.POSITIVE_INFINITY,
    select: (page) => new Map(page.items.map((unit) => [unit.id, unit])),
  });

export const MIN_SERVINGS = 1;

export const maxServingsFor = (baseServings: number): number => Math.max(24, baseServings * 4);

export const defaultServings = (recipe: Pick<RecipeView, "servings">): number | null =>
  recipe.servings === null ? null : Math.max(MIN_SERVINGS, recipe.servings);

export const formatYieldLabel = (yieldLabel: string | null | undefined): string | null => {
  if (yieldLabel === null || yieldLabel === undefined) return null;
  const trimmed = yieldLabel.trim();
  return trimmed === "" ? null : trimmed;
};

interface IngredientRow {
  readonly key: string;
  /** Null when both numeric quantity and qualitative unit are absent ("to taste"). */
  readonly quantity: string | null;
  readonly estimated: boolean;
  readonly name: string;
  readonly note: string | null;
  readonly optional: boolean;
}

export interface IngredientGroup {
  readonly key: string;
  readonly title: string | null;
  readonly rows: readonly IngredientRow[];
}

const formatLocalizedNumber = (value: string, language: string): string => {
  const baseLang = language.split("-")[0]?.toLowerCase() ?? "fr";
  return baseLang === "en" ? value : value.replace(".", ",");
};

export const unitDisplayLabel = (unit: Unit | undefined, language: string): string | null => {
  if (unit === undefined) return null;
  const lang = language.split("-")[0]?.toLowerCase();
  const display =
    unit.aliases.find((a) => a.lang === lang && a.isDisplay) ??
    unit.aliases.find((a) => a.lang === "und" && a.isDisplay) ??
    unit.aliases.find((a) => a.isDisplay);
  return display?.text ?? null;
};

const isMetricDecimalUnit = (unit: Unit | undefined): boolean => {
  if (unit === undefined || unit.system !== "metric") return false;
  if (unit.dimension !== "mass" && unit.dimension !== "volume") return false;
  if (!Number.isFinite(unit.toBase) || unit.toBase <= 0) return false;
  const log = Math.log10(unit.toBase);
  return Math.abs(Math.round(log) - log) < 1e-9;
};

const formatAmount = (
  value: number,
  unit: Unit | undefined,
  factor: number,
  language: string,
): string => {
  const rounded = roundForDisplay(value, unit ?? null, factor);
  const raw = isMetricDecimalUnit(unit) ? String(rounded) : formatQuantity(rounded);
  return formatLocalizedNumber(raw, language);
};

const resolveLineUnitLabel = (
  unitId: string | null,
  unitRaw: string | null,
  unit: Unit | undefined,
  language: string,
): string | null => {
  if (unitId !== null) {
    return unitDisplayLabel(unit, language) ?? (unit !== undefined ? null : unitId);
  }
  const raw = unitRaw?.trim() ?? "";
  return raw === "" ? null : raw;
};

const quantityText = (
  line: Line,
  unit: Unit | undefined,
  units: ReadonlyMap<string, Unit>,
  language: string,
  factor: number,
): string | null => {
  const label = resolveLineUnitLabel(line.unitId, line.unitRaw, unit, language);

  // Preserve qualitative units (e.g. "pincée", "pinch", "filet") even when quantityMin is null.
  if (line.quantityMin === null) {
    if (label === null) return null;
    return line.qtyOrigin === "estimated" ? `≈ ${label}` : label;
  }

  const min = formatAmount(line.quantityMin, unit, factor, language);
  const max =
    line.quantityMax === null ? null : formatAmount(line.quantityMax, unit, factor, language);
  const amount = max === null || max === min ? min : `${min}–${max}`;

  let text: string;
  if (line.packSize !== null) {
    const packUnit = line.packUnitId === null ? undefined : units.get(line.packUnitId);
    // Container pack size is intrinsic and never scales with serving factor.
    const packAmount = formatAmount(line.packSize, packUnit, 1, language);
    const packLabel =
      line.packUnitId === null
        ? null
        : (unitDisplayLabel(packUnit, language) ??
          (packUnit !== undefined ? null : line.packUnitId));
    const packText = packLabel === null ? packAmount : `${packAmount} ${packLabel}`;
    const base = `${amount} × ${packText}`;
    text = label === null ? base : `${base} ${label}`;
  } else {
    text = label === null ? amount : `${amount} ${label}`;
  }

  return line.qtyOrigin === "estimated" ? `≈ ${text}` : text;
};

/** Scales every line to `wanted` servings (or leaves unscaled when unknown) and formats it for display. */
export const buildIngredientGroups = (
  recipe: Pick<RecipeView, "groups" | "servings" | "language">,
  wanted: number | null,
  units: ReadonlyMap<string, Unit>,
): IngredientGroup[] => {
  const factor = wanted === null ? 1 : servingsFactor(recipe.servings, wanted);
  return recipe.groups.map((group) => ({
    key: group.key,
    title: group.title,
    rows: group.lines.map((line) => {
      const scaled = scaleLine(line, factor);
      const unit = line.unitId === null ? undefined : units.get(line.unitId);
      return {
        key: line.key,
        quantity: quantityText(scaled, unit, units, recipe.language, factor),
        estimated: line.qtyOrigin === "estimated",
        name: line.nameText === "" ? line.rawText : line.nameText,
        note: line.note,
        optional: line.optional,
      };
    }),
  }));
};

export interface TimePill {
  readonly kind: "prep" | "cook" | "total";
  readonly label: string;
  readonly value: string;
}

export const timePills = (times: RecipeView["times"]): TimePill[] => {
  const entries: [TimePill["kind"], number | null, string][] = [
    ["prep", times.prepMin, strings.recipe.prep],
    ["cook", times.cookMin, strings.recipe.cook],
    ["total", times.totalMin, strings.recipe.total],
  ];
  return entries.flatMap(([kind, minutes, label]) =>
    minutes === null ? [] : [{ kind, label, value: strings.minutes(minutes) }],
  );
};

export const sourceLine = (source: RecipeView["source"]): string | null => {
  let host: string | null = null;
  if (source.url !== null) {
    try {
      host = new URL(source.url).host.replace(/^www\./, "");
    } catch {
      host = null;
    }
  }
  const author = source.author === null ? null : strings.recipe.sourceBy(source.author);
  const parts = [host, author].filter((p): p is string => p !== null);
  return parts.length === 0 ? null : parts.join(" · ");
};

export const stepTimers = (step: { text: string; durationSec: number | null }) => {
  const durations = new Set<number>();
  if (step.durationSec !== null && step.durationSec > 0) durations.add(step.durationSec);
  for (const duration of extractDurationsFromText(step.text)) durations.add(duration.seconds);
  return Array.from(durations, (seconds) => ({
    id: String(seconds),
    seconds,
    label: formatDurationPill(seconds),
  }));
};
