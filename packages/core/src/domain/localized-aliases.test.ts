import { describe, expect, it } from "vitest";
import { buildCatalogIndex } from "./search";

describe("homonyms across catalog languages", () => {
  const row = (id: string, lang: string) => ({
    id,
    key: id,
    categoryKey: null,
    parentId: null,
    idf: 1,
    aliases: [{ lang, name: "paprika", nameNorm: "paprika", isPrimary: true }],
  });
  const ingredients = [row("pepper", "fi"), row("spice", "en")];
  it("uses the language for exact names, and never breaks a tie in that language", () => {
    expect(buildCatalogIndex(ingredients, "fi").aliasToIds.get("paprika")).toEqual(["pepper"]);
    expect(buildCatalogIndex(ingredients, "en").aliasToIds.get("paprika")).toEqual(["spice"]);
    expect(buildCatalogIndex(ingredients, "de").aliasToIds.get("paprika")).toHaveLength(2);
    expect(
      buildCatalogIndex([...ingredients, row("pepper2", "fi")], "fi").aliasToIds.get("paprika"),
    ).toEqual(["pepper", "pepper2"]);
  });
});

it("keeps cross-language homonyms ambiguous without a language hint", () => {
  const ingredient = (key: string, lang: string) => ({
    id: key,
    key,
    parentId: null,
    categoryKey: null,
    idf: 1,
    aliases: [{ name: "raisins", nameNorm: "raisins", lang, isPrimary: true }],
  });
  const rows = [ingredient("grape", "fr"), ingredient("raisins", "en")];
  expect(buildCatalogIndex(rows).aliasToIds.get("raisins")).toEqual(["grape", "raisins"]);
  expect(buildCatalogIndex(rows, "fr-FR").aliasToIds.get("raisins")).toEqual(["grape"]);
});
