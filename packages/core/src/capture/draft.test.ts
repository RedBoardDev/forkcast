import { describe, expect, it } from "vitest";
import { normalizeAndValidateDraft } from "./draft";
import { extractSchemaOrgRecipe } from "./schema-org";

const example = () => {
  const parsed = extractSchemaOrgRecipe([
    JSON.stringify({
      "@type": "Recipe",
      name: "Rice",
      recipeIngredient: ["200 g rice"],
      recipeInstructions: "Boil the rice.",
    }),
  ]);
  if (!parsed) throw new Error("Missing test recipe");
  return parsed.draft;
};

describe("capture draft validation", () => {
  it("keeps complete emoji at the limit and drops only the character split by the limit", () => {
    const draft = example();
    draft.title = `${"x".repeat(299)}🍋`;
    draft.description = "🍋".repeat(2500);
    draft.source.author = "Chef\0\uD800";
    draft.warnings = [`${"x".repeat(499)}🍋`];
    const result = normalizeAndValidateDraft(draft);
    expect(result?.title).toBe("x".repeat(299));
    expect(result?.description).toBe(draft.description);
    expect(result?.source.author).toBe("Chef�");
    expect(result?.warnings).toEqual(["x".repeat(499)]);
  });

  it("limits the editor fields and removes unsafe URLs without mutating the source", () => {
    const draft = example();
    draft.title = `  ${"x".repeat(350)} `;
    draft.source.url = "file:///recipe";
    draft.sourceUrl = "javascript:void(0)";
    draft.steps.push({ sectionTitle: null, text: "  ", durationSec: null });
    draft.warnings = ["x".repeat(800)];
    const result = normalizeAndValidateDraft(draft);
    expect(result?.title).toBe("x".repeat(300));
    expect(result?.source.url).toBeNull();
    expect(result?.sourceUrl).toBeNull();
    expect(result?.warnings[0]).toHaveLength(500);
    expect(result?.steps).toHaveLength(1);
    expect(draft.steps).toHaveLength(2);
  });

  it("rejects schema errors and a title without any nonblank ingredients or steps", () => {
    const draft = example();
    expect(normalizeAndValidateDraft({ ...draft, servings: -1 })).toBeNull();
    expect(
      normalizeAndValidateDraft({
        ...draft,
        groups: [],
        steps: [{ text: "  ", durationSec: null, sectionTitle: null }],
      }),
    ).toBeNull();
    expect(normalizeAndValidateDraft({ ...draft, steps: [] })?.title).toBe("Rice");
  });
});
