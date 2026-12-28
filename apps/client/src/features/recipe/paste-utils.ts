export const MAX_PASTE_BATCH = 100;

const BARE_INGREDIENT_HEADING_RE =
  /^(?:les\s+)?(?:ingr[ée]dients?|ingredients?|liste\s+des\s+ingr[ée]dients?|pour\s+la\s+recette|for\s+the\s+recipe)\s*:?$/iu;

const SECTION_HEADING_COLON_RE = /^[^0-9¼½¾⅓⅔⅛⅜⅝⅞]+:\s*$/u;

const MARKDOWN_HEADING_RE = /^#{1,6}\s+\S/;

/**
 * Returns true when a pasted line is a section/list heading rather than an ingredient
 * (e.g. "Ingrédients:", "Ingredients :", "Pour la sauce:", "For the glaze:", "## Pâte").
 */
export const isIngredientHeadingLine = (raw: string): boolean => {
  const cleaned = raw
    .trim()
    .replace(/^[*_•\-–—\s]+/, "")
    .replace(/[*_]+$/g, "")
    .trim();
  if (cleaned === "") return true;
  if (MARKDOWN_HEADING_RE.test(raw.trim())) return true;
  if (BARE_INGREDIENT_HEADING_RE.test(cleaned)) return true;
  if (SECTION_HEADING_COLON_RE.test(cleaned) && cleaned.length <= 60) return true;
  return false;
};

export interface PasteBatchResult {
  readonly batchLines: readonly string[];
  readonly skippedHeadings: number;
  readonly remainingText: string;
  readonly remainingCount: number;
}

/**
 * Splits a pasted ingredient list, filters heading lines, takes up to `maxLines` lines
 * for analysis, and preserves any overflow lines verbatim so user text is never erased.
 */
export const preparePasteBatch = (
  rawText: string,
  maxLines: number = MAX_PASTE_BATCH,
): PasteBatchResult => {
  const nonEmpty = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const ingredientLines: string[] = [];
  let skippedHeadings = 0;

  for (const line of nonEmpty) {
    if (isIngredientHeadingLine(line)) {
      skippedHeadings += 1;
      continue;
    }
    ingredientLines.push(line);
  }

  const batchLines = ingredientLines.slice(0, maxLines);
  const overflow = ingredientLines.slice(maxLines);

  return {
    batchLines,
    skippedHeadings,
    remainingText: overflow.join("\n"),
    remainingCount: overflow.length,
  };
};
