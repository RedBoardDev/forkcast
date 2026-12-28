import { describe, expect, it } from "vitest";
import { parseIngredientLine } from "./ingredient-parser";

describe("quantities and names encountered in published recipes", () => {
  it.each([
    ["1 and 1/2 teaspoons salt", 1.5, "tsp", "salt"],
    ["1 and 3/4 cups (396g) butter", 1.75, "cup", "butter"],
    ["n. 3 rkl korppujauhoja", 3, "rkl", "korppujauhoja"],
    ["1prk tomaattia", 1, "can", "tomaattia"],
    ["2 pkt kahvia", 2, "packet", "kahvia"],
    ["1 ps herneitä", 1, "packet", "herneitä"],
    ["Heaping ½ teaspoon cumin", 0.5, "tsp", "cumin"],
    ["1 rôti de boeuf de 1 kg à 1,2 kg", 1, null, "rôti de boeuf de 1 kg à 1,2 kg"],
    ["2 boneless, skinless chicken breasts", 2, null, "chicken breasts"],
    ["1.5 lb / 750 g chicken", 1.5, "lb", "chicken"],
    ["4 carrots (chopped (2 cups))", 4, null, "carrots"],
    ["200 g:n pala juuriselleriä", 200, "g", "juuriselleriä"],
  ] as const)("reads %s", (rawText, quantityMin, unitId, nameText) => {
    expect(parseIngredientLine(rawText, { language: "fi" })).toMatchObject({
      rawText,
      quantityMin,
      unitId,
      nameText,
    });
  });
  it("preserves approximate amounts and preparation notes", () => {
    expect(parseIngredientLine("n. 3 rkl jauhoja", { language: "fi" }).qtyOrigin).toBe("estimated");
    expect(parseIngredientLine("2 boneless, skinless chicken breasts").note).toBe(
      "boneless, skinless",
    );
    expect(parseIngredientLine("1.5 lb / 750 g chicken").note).toBe("750 g");
  });
});
