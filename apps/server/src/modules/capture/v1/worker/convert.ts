import {
  normalizeAndValidateDraft,
  scoreEvidenceSufficiency,
  verifyDraftFacts,
} from "@forkcast/core/capture";
import {
  CAPTURE_INTENTS,
  CAPTURE_REASON_CODES,
  type CaptureDraft,
  type CaptureIntent,
  EVIDENCE_KINDS,
} from "@forkcast/core/contracts";
import { type Evidence, hasText, isRecord, publicUrl, readSchemaRecipe } from "../domain/evidence";
import { type NeedsInput, needsInput } from "../domain/outcome";
import type { Acquisition } from "./acquire";
import {
  aiRecipeToDraft,
  enrichDraft,
  type MatchLines,
  partialSchemaDraftToText,
} from "./build-draft";
import type { RecipeModel } from "./providers/recipe";
import { collectVisuals, type LoadImage } from "./visuals";

interface ConversionInput {
  readonly intent: CaptureIntent;
  readonly localeHint: string | null;
  readonly sourceUrl: string | null;
}

interface ConversionPorts {
  readonly model: RecipeModel;
  readonly matchLines: MatchLines;
  readonly loadImage: LoadImage;
}

const validate = (draft: CaptureDraft): CaptureDraft | NeedsInput =>
  normalizeAndValidateDraft(draft) ??
  needsInput(
    CAPTURE_REASON_CODES.EXTRACTION_FAILED,
    "Extracted recipe draft was incomplete or invalid. Please add details or edit manually.",
  );

const generate = async (
  evidence: readonly Evidence[],
  localeHint: string | null,
  { model, matchLines }: ConversionPorts,
) => {
  const prompt = evidence
    .flatMap((row) =>
      row.kind === EVIDENCE_KINDS.USER_TEXT && hasText(row) ? [row.textContent] : [],
    )
    .join("\n\n")
    .trim();
  if (!prompt) return needsInput(CAPTURE_REASON_CODES.INSUFFICIENT_CONTENT, "Prompt text is empty");
  const intent = CAPTURE_INTENTS.GENERATE;
  const recipe = await model({ intent, localeHint: localeHint ?? undefined, evidenceText: prompt });
  if ("kind" in recipe) return recipe;
  const draft = await aiRecipeToDraft(matchLines, recipe, {
    intent,
    sourceUrl: null,
    sourceAuthorFallback: null,
  });
  return validate(verifyDraftFacts(draft, [prompt], { intent }));
};

export const convertCapture = async (
  input: ConversionInput,
  evidence: readonly Evidence[],
  acquired: Acquisition,
  ports: ConversionPorts,
): Promise<CaptureDraft | NeedsInput> => {
  const { intent, sourceUrl, localeHint } = input;
  if (intent === CAPTURE_INTENTS.GENERATE) return generate(evidence, localeHint, ports);

  const schema = readSchemaRecipe(evidence, sourceUrl, localeHint);
  if (schema?.isComplete) return validate(await enrichDraft(ports.matchLines, schema.draft));

  const texts = evidence.flatMap((row) => {
    switch (row.kind) {
      case EVIDENCE_KINDS.USER_TEXT:
      case EVIDENCE_KINDS.TRANSCRIPT:
      case EVIDENCE_KINDS.CAPTION:
      case EVIDENCE_KINDS.PAGE_META:
      case EVIDENCE_KINDS.PAGE_TEXT:
        return hasText(row) ? [row.textContent] : [];
      default:
        return [];
    }
  });
  if (schema) {
    const partial = partialSchemaDraftToText(schema.draft);
    if (partial) texts.unshift(partial);
  }

  const visuals = await collectVisuals(evidence, acquired, ports.loadImage);
  if (visuals.kind === "needs_input") return visuals;
  const hasVisualEvidence = visuals.mediaMode !== "text";
  const hasUserText = evidence.some((row) => row.kind === EVIDENCE_KINDS.USER_TEXT && hasText(row));
  const hasTranscript = evidence.some(
    (row) => row.kind === EVIDENCE_KINDS.TRANSCRIPT && hasText(row),
  );
  const score = scoreEvidenceSufficiency({ texts, hasUserText, hasTranscript });
  if (!hasVisualEvidence && score.level === "weak") {
    const reason =
      (!hasUserText && !hasTranscript ? acquired.emptyReason : undefined) ??
      score.reasonCode ??
      CAPTURE_REASON_CODES.INSUFFICIENT_CONTENT;
    return needsInput(
      reason,
      reason === CAPTURE_REASON_CODES.LOGIN_WALL
        ? "The source page is behind a login wall. Paste the recipe caption or text to continue."
        : "Not enough recipe content was found. Add more details or enter the recipe manually.",
    );
  }

  const recipe = await ports.model({
    intent,
    localeHint: localeHint ?? undefined,
    sourceUrl: publicUrl(sourceUrl),
    evidenceText: score.cleanedText,
    ...(hasVisualEvidence ? { images: visuals.images, mediaMode: visuals.mediaMode } : {}),
  });
  if ("kind" in recipe) return recipe;

  const meta = evidence.find((row) => row.kind === EVIDENCE_KINDS.PAGE_META)?.meta;
  const draft = await aiRecipeToDraft(ports.matchLines, recipe, {
    intent,
    sourceUrl,
    sourceAuthorFallback: isRecord(meta) && typeof meta.author === "string" ? meta.author : null,
  });
  draft.warnings.push(...acquired.warnings);
  if (recipe.unreadableHandwriting) {
    draft.warnings.push(
      "Some handwriting could not be read. Check the original pages before saving.",
    );
  }
  return validate(
    verifyDraftFacts(draft, texts, {
      intent,
      hasVisualEvidence,
      uncertainLineTexts: recipe.uncertainLines,
    }),
  );
};
