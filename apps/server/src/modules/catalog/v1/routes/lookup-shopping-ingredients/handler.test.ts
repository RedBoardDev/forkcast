import { describe, expect, it } from "vitest";
import { resolveShoppingIngredients } from "./handler";

const ingredient = (id: string, lang: string, name = "paprika") => ({
  id,
  key: id,
  locked: false,
  parentId: null,
  status: "active",
  category: null,
  aliases: [{ name, lang, isPrimary: true }],
  conversions: [],
});
const pepper = ingredient("pepper", "fi");
const spice = ingredient("spice", "en");
const lines = [{ name: "paprika", ingredientId: null }];
describe("shopping ingredient resolution", () => {
  it("selects only exact unambiguous aliases, respecting the recipe language", () => {
    expect(resolveShoppingIngredients(lines, "fi-FI", [pepper, spice], [])[0]?.id).toBe("pepper");
    expect(resolveShoppingIngredients(lines, "en", [pepper, spice], [])[0]?.id).toBe("spice");
    expect(resolveShoppingIngredients(lines, undefined, [pepper, spice], [])).toEqual([null]);
    expect(
      resolveShoppingIngredients(lines, "fi", [pepper, ingredient("other", "fi")], []),
    ).toEqual([null]);
    expect(
      resolveShoppingIngredients(
        [{ name: "smoked paprika", ingredientId: null }],
        "fi",
        [pepper],
        [],
      ),
    ).toEqual([null]);
  });
  it("keeps explicit identities and user names while filling missing labels", () => {
    const defaults = [pepper, spice];
    const stored = [ingredient("pepper", "fr", "Poivron")];
    expect(
      resolveShoppingIngredients(
        [{ name: "paprika", ingredientId: "pepper" }],
        "en",
        stored,
        defaults,
      ),
    ).toMatchObject([{ id: "pepper", label: "Poivron", finnishName: "paprika" }]);
  });
});

it("never restores deprecated ingredients or disabled aliases from bundled names", () => {
  const locked = { ...ingredient("pepper", "fi", "punainen paprika"), locked: true };
  const retired = { ...pepper, status: "deprecated" };
  expect(resolveShoppingIngredients(lines, "fi", [locked], [pepper])).toEqual([null]);
  expect(resolveShoppingIngredients(lines, "fi", [retired], [pepper])).toEqual([null]);
});

it("resolves preparation and merges draft weights only for missing, unlocked conversions", () => {
  const def = {
    ...ingredient("carrot", "en", "carrots"),
    conversions: [
      { unitId: "piece", gramsPerUnit: 80 },
      { unitId: "cup", gramsPerUnit: 120 },
    ],
  };
  const local = { ...def, conversions: [{ unitId: "piece", gramsPerUnit: 92 }] };
  const need = [{ ingredientId: null, name: "medium carrots chopped" }];
  expect(resolveShoppingIngredients(need, "en", [local], [def])[0]?.conversions).toEqual([
    ...local.conversions,
    def.conversions[1],
  ]);
  expect(
    resolveShoppingIngredients(need, "en", [{ ...local, locked: true }], [def])[0]?.conversions,
  ).toEqual(local.conversions);
});
