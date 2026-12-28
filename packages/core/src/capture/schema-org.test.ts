import { describe, expect, it } from "vitest";
import { captureDraftSchema } from "../contracts/capture";
import { extractSchemaOrgRecipe, parseIsoDurationMinutes, parseRecipeYield } from "./schema-org";

describe("schema-org extractor", () => {
  it("parses ISO 8601 durations cleanly", () => {
    expect(parseIsoDurationMinutes("PT1H30M")).toBe(90);
    expect(parseIsoDurationMinutes("P0DT0H25M")).toBe(25);
    expect(parseIsoDurationMinutes("PT90S")).toBe(2);
    expect(parseIsoDurationMinutes("PT0M")).toBe(0);
    expect(parseIsoDurationMinutes("")).toBeNull();
  });

  it("separates servings from item yields so 45 cookies never becomes 45 dinners", () => {
    expect(parseRecipeYield("45 cookies")).toEqual({ servings: null, yieldLabel: "45 cookies" });
    expect(parseRecipeYield(["45", "45 cookies"])).toEqual({
      servings: null,
      yieldLabel: "45 cookies",
    });
    expect(parseRecipeYield("4 servings")).toEqual({ servings: 4, yieldLabel: null });
    expect(parseRecipeYield("Pour 6 personnes")).toEqual({ servings: 6, yieldLabel: null });
    expect(parseRecipeYield("4-6 portions")).toEqual({ servings: 4, yieldLabel: "4-6 portions" });
    expect(parseRecipeYield("4")).toEqual({ servings: 4, yieldLabel: null });
  });

  it("resolves @graph, @id references, HowToSection steps, and parses ingredients", () => {
    const jsonLd = JSON.stringify({
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "Person", "@id": "#author", name: "Chef Claire" },
        {
          "@type": "Recipe",
          "@id": "#recipe",
          name: "Gâteau au chocolat",
          description: "Un fondant rapide.",
          inLanguage: "fr-FR",
          author: { "@id": "#author" },
          prepTime: "PT15M",
          cookTime: "PT25M",
          recipeYield: "6 personnes",
          recipeIngredient: ["200 g chocolat noir", "3 œufs", "1 pincée de sel"],
          recipeInstructions: [
            {
              "@type": "HowToSection",
              name: "Pâte",
              itemListElement: [
                { "@type": "HowToStep", text: "Faire fondre le chocolat 5 min." },
                { "@type": "HowToStep", text: "Ajouter les œufs et le sel." },
              ],
            },
            {
              "@type": "HowToSection",
              name: "Cuisson",
              itemListElement: [{ "@type": "HowToStep", text: "Enfourner 25 min à 180 °C." }],
            },
          ],
        },
      ],
    });

    const result = extractSchemaOrgRecipe([jsonLd], {
      sourceUrl: "https://cuisine.example.com/gateau-chocolat",
    });
    expect(result).not.toBeNull();
    expect(result?.isComplete).toBe(true);
    expect(result?.multipleRecipes).toBe(false);
    expect(result?.draft.title).toBe("Gâteau au chocolat");
    expect(result?.draft.language).toBe("fr-FR");
    expect(result?.draft.source.author).toBe("Chef Claire");
    expect(result?.draft.source.kind).toBe("web");
    expect(result?.draft.servings).toBe(6);
    expect(result?.draft.times).toEqual({ prepMin: 15, cookMin: 25, totalMin: 40 });
    expect(result?.draft.groups[0]?.lines).toHaveLength(3);
    expect(result?.draft.groups[0]?.lines[0]).toMatchObject({
      quantityMin: 200,
      unitId: "g",
      nameText: "chocolat noir",
      qtyOrigin: "source",
    });
    expect(result?.draft.steps).toHaveLength(3);
    expect(result?.draft.steps[0]?.sectionTitle).toBe("Pâte");
    expect(result?.draft.steps[0]?.durationSec).toBe(300);
    expect(result?.draft.steps[2]?.sectionTitle).toBe("Cuisson");
    expect(result?.draft.steps[2]?.durationSec).toBe(1500);
  });

  it("handles cyclic @id references safely without crashing", () => {
    const cyclic = JSON.stringify({
      "@graph": [
        { "@id": "#a", "@type": "Person", name: { "@id": "#b" } },
        { "@id": "#b", "@type": "Person", name: { "@id": "#a" } },
        {
          "@type": "Recipe",
          name: "Simple Toast",
          recipeIngredient: ["2 slices bread"],
          recipeInstructions: "Toast bread for 2 min.",
        },
      ],
    });
    const result = extractSchemaOrgRecipe([cyclic]);
    expect(result?.isComplete).toBe(true);
    expect(result?.draft.title).toBe("Simple Toast");
  });

  it("prefers a complete Recipe node over an earlier incomplete stub, preserves bare yield ranges, and clamps overly long fields to pass captureDraftSchema", () => {
    expect(parseRecipeYield("4-6")).toEqual({ servings: 4, yieldLabel: "4-6" });

    const longIngredient = `200 g ${"extra virgin olive oil cold pressed from Andalusia ".repeat(6)}`;
    const longSection = "Section ".repeat(40);
    const longAuthor = "Chef ".repeat(60);

    const jsonLd = JSON.stringify({
      "@graph": [
        {
          "@type": "Recipe",
          name: "Incomplete Stub",
        },
        {
          "@type": "Recipe",
          name: "Complete Olive Cake",
          author: longAuthor,
          recipeYield: "4-6",
          prepTime: "PT15M",
          recipeIngredient: [longIngredient],
          recipeInstructions: [
            {
              "@type": "HowToSection",
              name: longSection,
              itemListElement: [{ "@type": "HowToStep", text: "Bake for 30 min." }],
            },
          ],
        },
      ],
    });

    const result = extractSchemaOrgRecipe([jsonLd], { sourceUrl: "https://cook.example.com/cake" });
    expect(result).not.toBeNull();
    expect(result?.isComplete).toBe(true);
    expect(result?.draft.title).toBe("Complete Olive Cake");
    expect(result?.draft.servings).toBe(4);
    expect(result?.draft.yieldLabel).toBe("4-6");
    // Only prepTime present without cookTime -> totalMin stays null
    expect(result?.draft.times).toEqual({ prepMin: 15, cookMin: null, totalMin: null });
    expect(result?.draft.groups[0]?.lines[0]?.nameText.length).toBeLessThanOrEqual(200);
    expect(result?.draft.steps[0]?.sectionTitle?.length ?? 0).toBeLessThanOrEqual(200);
    expect(result?.draft.source.author?.length ?? 0).toBeLessThanOrEqual(200);
    expect(captureDraftSchema.safeParse(result?.draft).success).toBe(true);
  });
});

describe("recipe sites with mixed structured data", () => {
  it("recovers escaped script data and keeps a valid string at an emoji truncation boundary", () => {
    const raw = JSON.stringify({
      "@type": "Recipe",
      name: `${"x".repeat(299)}🍫`,
      recipeIngredient: ["100 g chocolate"],
      recipeInstructions: "Melt chocolate.",
    }).replaceAll('"', "&quot;");
    const result = extractSchemaOrgRecipe([raw]);
    expect(result?.isComplete).toBe(true);
    expect(result?.draft.title).toBe("x".repeat(299));
  });

  it("uses the page's main recipe, preserving linked and multiline lists in the source language", () => {
    const raw = JSON.stringify({
      "@graph": [
        {
          "@type": "Recipe",
          name: "Related dish",
          recipeIngredient: ["salt"],
          recipeInstructions: "Season.",
        },
        { "@type": "WebPage", mainEntity: { "@id": "#main" } },
        { "@id": "#flour", "@type": "HowToSupply", name: "200 g flour" },
        {
          "@id": "#main",
          "@type": ["Article", "schema:Recipe"],
          name: { "@value": "Butter pancakes" },
          recipeIngredient: {
            "@list": [{ "@id": "#flour" }, "2 eggs<br/>1 cup milk", { text: "2 tbsp butter" }],
          },
          recipeInstructions: {
            "@list": [
              {
                "@type": "HowToSection",
                name: "Batter",
                itemListElement: {
                  "@type": "ListItem",
                  item: {
                    "@type": "HowToStep",
                    text: "<p>1. Mix well.</p><p>2. Rest 15 minutes.</p>",
                  },
                },
              },
              { "@type": "HowToSection", name: "Pan", text: "1.5 minutes per side." },
            ],
          },
        },
      ],
    });
    const result = extractSchemaOrgRecipe(["{ broken", `<!-- ${raw} -->`], {
      languageHint: "fr-FR",
    });
    expect(result).toMatchObject({
      multipleRecipes: true,
      isComplete: true,
      draft: {
        title: "Butter pancakes",
        language: "en",
        steps: [
          { sectionTitle: "Batter", text: "Mix well." },
          { sectionTitle: "Batter", text: "Rest 15 minutes.", durationSec: 900 },
          { sectionTitle: "Pan", text: "1.5 minutes per side.", durationSec: 90 },
        ],
      },
    });
    expect(result?.draft.groups[0]?.lines.map((l) => l.rawText)).toEqual([
      "200 g flour",
      "2 eggs",
      "1 cup milk",
      "2 tbsp butter",
    ]);
    expect(captureDraftSchema.safeParse(result?.draft).success).toBe(true);
  });

  it("resolves cyclic sections once and retains later instructions", () => {
    const graph = JSON.stringify([
      {
        "@type": "HowToSection",
        "@id": "#loop",
        name: "Sauce",
        itemListElement: [{ "@id": "#loop" }, { "@id": "#loop" }, "Stir."],
      },
      {
        "@type": "Recipe",
        name: "Gravy",
        recipeIngredient: ["2 tbsp flour"],
        recipeInstructions: [{ "@id": "#loop" }, "Serve."],
      },
    ]);
    expect(extractSchemaOrgRecipe([graph])?.draft.steps.map((s) => s.text)).toEqual([
      "Stir.",
      "Serve.",
    ]);
  });

  it("does not mistake item counts for servings, including array and structured yields", () => {
    expect(parseRecipeYield("Pour 2 tartes")).toEqual({
      servings: null,
      yieldLabel: "Pour 2 tartes",
    });
    expect(parseRecipeYield(["1 cake", "8—10 servings"])).toEqual({
      servings: 8,
      yieldLabel: "8—10 servings",
    });
    expect(
      parseRecipeYield({ "@type": "QuantitativeValue", value: 6, unitText: "portions" }),
    ).toEqual({ servings: 6, yieldLabel: null });
    expect(parseRecipeYield("6 à 4 personnes").servings).toBeNull();
    expect(parseRecipeYield("1.5 servings").servings).toBeNull();
  });

  it("rejects malformed or out-of-range durations but keeps fractional hours", () => {
    for (const raw of ["p", "pt", "P1DT", "PT99999999999H", -1, "-20 minutes"]) {
      expect(parseIsoDurationMinutes(raw)).toBeNull();
    }
    expect(parseIsoDurationMinutes("PT1,5H")).toBe(90);
    expect(parseIsoDurationMinutes("1 heure 20 minutes")).toBe(80);
  });
});
