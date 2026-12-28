import {
  type CaptureDraft,
  captureDraftSchema,
  MAX_CAPTURE_WARNING_LENGTH,
} from "../contracts/capture";
import { RECIPE_LIMITS } from "../contracts/recipe";
import { isSafeHttpUrl } from "../contracts/url";
import { limitText } from "../domain/text-limit";

const optionalText = (text: string | null, limit: number) =>
  text === null ? null : limitText(text, limit);

export const normalizeAndValidateDraft = (draft: CaptureDraft): CaptureDraft | null => {
  const safeSourceUrl =
    draft.source.url !== null && isSafeHttpUrl(draft.source.url) ? draft.source.url : null;
  const safeDraftUrl =
    draft.sourceUrl !== null && isSafeHttpUrl(draft.sourceUrl) ? draft.sourceUrl : safeSourceUrl;

  const clamped: CaptureDraft = {
    ...draft,
    title: limitText(draft.title.trim(), RECIPE_LIMITS.title),
    description: optionalText(draft.description, RECIPE_LIMITS.description),
    cuisine: optionalText(draft.cuisine, RECIPE_LIMITS.cuisine),
    yieldLabel: optionalText(draft.yieldLabel, RECIPE_LIMITS.yieldLabel),
    groups: draft.groups.slice(0, RECIPE_LIMITS.groups).map((group) => ({
      ...group,
      title: optionalText(group.title, RECIPE_LIMITS.groupTitle),
      lines: group.lines
        .filter((line) => line.rawText.trim() !== "")
        .slice(0, RECIPE_LIMITS.linesPerGroup)
        .map((line) => ({
          ...line,
          rawText: limitText(line.rawText.trim(), RECIPE_LIMITS.rawText),
          nameText: limitText(line.nameText.trim(), RECIPE_LIMITS.nameText),
          note: optionalText(line.note, RECIPE_LIMITS.note),
          unitRaw: optionalText(line.unitRaw, RECIPE_LIMITS.unitRaw),
        })),
    })),
    steps: draft.steps
      .filter((step) => step.text.trim() !== "")
      .slice(0, RECIPE_LIMITS.steps)
      .map((step) => ({
        ...step,
        sectionTitle: optionalText(step.sectionTitle, RECIPE_LIMITS.sectionTitle),
        text: limitText(step.text.trim(), RECIPE_LIMITS.stepText),
      })),
    source: {
      kind: draft.source.kind,
      url: safeSourceUrl,
      author: optionalText(draft.source.author, RECIPE_LIMITS.author),
    },
    warnings: draft.warnings.map((warning) => limitText(warning, MAX_CAPTURE_WARNING_LENGTH)),
    sourceUrl: safeDraftUrl,
  };

  const parsed = captureDraftSchema.safeParse(clamped);
  if (!parsed.success) return null;

  const ingredientCount = parsed.data.groups.reduce((sum, g) => sum + g.lines.length, 0);
  if (
    parsed.data.title.trim() === "" ||
    (ingredientCount === 0 && parsed.data.steps.length === 0)
  ) {
    return null;
  }

  return parsed.data;
};
