import { describe, expect, it } from "vitest";
import { extractSchemaOrgRecipe, parseRecipeYield } from "./schema-org";
import { scoreEvidenceSufficiency } from "./sufficiency";

// Synthetic recipes that reproduce publisher markup patterns seen on real pages.
const extract = (recipe: Record<string, unknown>, languageHint?: string) =>
  extractSchemaOrgRecipe(
    [
      JSON.stringify({
        "@type": "Recipe",
        name: "Test dish",
        recipeIngredient: ["100 g flour", "1 tsp salt"],
        recipeInstructions: ["Mix the flour."],
        ...recipe,
      }),
    ],
    { languageHint },
  )?.draft;

describe("publisher markup patterns", () => {
  it("detects Finnish without inLanguage, even against a French locale hint", () => {
    const draft = extract(
      {
        name: "Lettutaikina",
        recipeYield: "4 annosta",
        recipeIngredient: ["2 dl vehnäjauhoja", "1 tl suolaa", "2 rkl öljyä"],
        recipeInstructions: ["Sekoita ainekset."],
      },
      "fr",
    );
    expect(draft?.language).toBe("fi");
    expect(draft?.servings).toBe(4);
  });

  it("keeps the locale hint when the text gives no clear language", () => {
    expect(extract({ recipeIngredient: ["tofu"], recipeInstructions: ["Wok."] }, "en")).toEqual(
      expect.objectContaining({ language: "en" }),
    );
  });

  it("reads Finnish and side-dish servings but not Finnish piece counts", () => {
    expect(parseRecipeYield("6 hengelle")).toEqual({ servings: 6, yieldLabel: null });
    expect(parseRecipeYield("noin 4 annosta")).toEqual({
      servings: 4,
      yieldLabel: "noin 4 annosta",
    });
    expect(parseRecipeYield(["8", "8 - 10 as a side"])).toEqual({
      servings: 8,
      yieldLabel: "8 - 10 as a side",
    });
    expect(parseRecipeYield("12 palaa")).toEqual({ servings: null, yieldLabel: "12 palaa" });
  });

  it("treats zero durations as not stated", () => {
    expect(extract({ prepTime: "PT00M", cookTime: "PT00M", totalTime: "PT1H" })?.times).toEqual({
      prepMin: null,
      cookMin: null,
      totalMin: 60,
    });
    expect(extract({ prepTime: "PT15M", cookTime: "PT0M" })?.times).toEqual({
      prepMin: 15,
      cookMin: null,
      totalMin: 15,
    });
  });

  it("removes recipe-plugin residue from ingredient lines", () => {
    const lines = extract({
      recipeIngredient: ["2 tsp curry ((Note 1))", "1 onion (, diced)", "3 Œuf(s)"],
    })?.groups[0]?.lines;
    expect(lines?.map(({ nameText, note }) => [nameText, note])).toEqual([
      ["curry", "Note 1"],
      ["onion", "diced"],
      ["Œuf", null],
    ]);
  });

  it("keeps literal source wording for a second parsing pass and for review", () => {
    const recipeIngredient = ["2 gousse(s) d’ail", "1 onion (, diced)", "1 tsp sugar ((optional))"];
    const lines = extract({ recipeIngredient })?.groups[0]?.lines;
    expect(lines?.map((l) => l.rawText)).toEqual(recipeIngredient);
    expect(lines?.map((l) => l.nameText)).toEqual(["ail", "onion", "sugar"]);
  });

  it("turns standalone uppercase steps into section titles", () => {
    const steps = extract({
      recipeInstructions: ["DOUGH", "Mix the flour.", "Knead.", "ICING:", "Whisk.", "ENJOY"],
    })?.steps;
    expect(steps?.map(({ sectionTitle, text }) => [sectionTitle, text])).toEqual([
      ["DOUGH", "Mix the flour."],
      ["DOUGH", "Knead."],
      ["ICING", "Whisk."],
      ["ICING", "ENJOY"],
    ]);
  });

  it("keeps every step of a recipe written entirely in uppercase", () => {
    const steps = extract({ recipeInstructions: ["MIX", "BAKE", "SERVE"] })?.steps;
    expect(steps?.map((step) => step.text)).toEqual(["MIX", "BAKE", "SERVE"]);
  });

  it("completes an author whose name holds only the given name", () => {
    const author = { "@type": "Person", name: "Ada", familyName: "Example" };
    expect(extract({ author })?.source.author).toBe("Ada Example");
    expect(extract({ author: { ...author, name: "Ada Example" } })?.source.author).toBe(
      "Ada Example",
    );
  });
});

describe("Finnish text sufficiency", () => {
  it("accepts a plain Finnish recipe", () => {
    const result = scoreEvidenceSufficiency({
      texts: ["Ainekset\n2 dl maitoa\n1 rkl sokeria\n1 prk kermaa\nSekoita ja paista uunissa."],
    });
    expect(result.level).toBe("strong");
  });

  it("rejects a Finnish teaser that links to the recipe elsewhere", () => {
    const result = scoreEvidenceSufficiency({
      texts: ["Paras joulukakku ikinä! Lue lisää ja osta resepti täältä. Resepti on kirjassani."],
    });
    expect(result.level).toBe("weak");
  });
});
