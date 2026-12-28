import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { normalizeName } from "../domain/catalog-id";
import {
  type CatalogSeedFiles,
  findSeedDir,
  parseCatalogSeed,
  readCatalogSeed,
} from "./seed-files";

const seedDir = findSeedDir();
const realFiles: CatalogSeedFiles = {
  manifest: readFileSync(join(seedDir, "manifest.json"), "utf8"),
  units: readFileSync(join(seedDir, "units.jsonl"), "utf8"),
  categories: readFileSync(join(seedDir, "categories.jsonl"), "utf8"),
  ingredients: readFileSync(join(seedDir, "ingredients.jsonl"), "utf8"),
};

const ingredient = (record: Record<string, unknown>) =>
  JSON.stringify({
    key: "zz_test",
    categoryKey: "produce",
    aliases: [{ lang: "en", name: "zz test", kind: "label", isPrimary: true }],
    conversions: [],
    ...record,
  });

const withIngredient = (line: string): CatalogSeedFiles => ({
  ...realFiles,
  ingredients: `${realFiles.ingredients}${line}\n`,
});

describe("catalog seed files", () => {
  it("parse and pass the cross-record checks", () => {
    const seed = readCatalogSeed();
    expect(seed.units.length).toBeGreaterThanOrEqual(25);
    expect(seed.categories.length).toBeGreaterThanOrEqual(12);
    expect(seed.ingredients.length).toBeGreaterThanOrEqual(50);
    const unitIds = seed.units.map((unit) => unit.id);
    for (const id of [
      "g",
      "kg",
      "ml",
      "cl",
      "dl",
      "l",
      "tsp",
      "tbsp",
      "tsp_metric",
      "tbsp_metric",
      "cup",
      "rkl",
      "tl",
    ]) {
      expect(unitIds).toContain(id);
    }
    for (const id of ["pinch", "piece", "clove", "slice", "can", "bunch"]) {
      expect(unitIds).toContain(id);
    }
  });

  it("maps French spoon aliases to metric 15 ml / 5 ml units without altering US tbsp/tsp", () => {
    const units = new Map(readCatalogSeed().units.map((unit) => [unit.id, unit]));
    const tbspMetric = units.get("tbsp_metric");
    const tspMetric = units.get("tsp_metric");
    const tbspUs = units.get("tbsp");
    const tspUs = units.get("tsp");

    expect(tbspMetric).toMatchObject({ dimension: "volume", toBase: 15, system: "metric" });
    expect(tbspMetric?.aliases.map((a) => a.text)).toEqual(
      expect.arrayContaining(["càs", "c. à s.", "cs", "cuillère à soupe"]),
    );
    expect(tspMetric).toMatchObject({ dimension: "volume", toBase: 5, system: "metric" });
    expect(tspMetric?.aliases.map((a) => a.text)).toEqual(
      expect.arrayContaining(["càc", "c. à c.", "cc", "cuillère à café"]),
    );

    expect(tbspUs).toMatchObject({ dimension: "volume", toBase: 14.7868, system: "us" });
    expect(tbspUs?.aliases.some((a) => a.lang === "fr")).toBe(false);
    expect(tspUs).toMatchObject({ dimension: "volume", toBase: 4.92892, system: "us" });
    expect(tspUs?.aliases.some((a) => a.lang === "fr")).toBe(false);
  });

  it("give every ingredient a primary French, English and Finnish name", () => {
    const seed = readCatalogSeed();
    expect(seed.ingredients.length).toBeGreaterThanOrEqual(200);
    for (const record of seed.ingredients) {
      for (const lang of ["fr", "en", "fi"]) {
        const primary = record.aliases.filter((alias) => alias.lang === lang && alias.isPrimary);
        expect(primary, `${record.key} ${lang}`).toHaveLength(1);
      }
    }
  });

  it("keeps same-language aliases unambiguous except justified non-primary overlaps", () => {
    const seed = readCatalogSeed();
    const byLangName = new Map<string, { key: string; isPrimary: boolean }[]>();
    for (const record of seed.ingredients) {
      for (const alias of record.aliases) {
        const norm = `${alias.lang}:${normalizeName(alias.name).replace(/\s+/g, " ")}`;
        const owners = byLangName.get(norm) ?? [];
        owners.push({ key: record.key, isPrimary: alias.isPrimary });
        byLangName.set(norm, owners);
      }
    }

    const shared = [...byLangName.entries()]
      .filter(([, owners]) => new Set(owners.map((owner) => owner.key)).size > 1)
      .map(([norm, owners]) => [norm, owners.map((owner) => owner.key).sort()]);
    expect(shared).toEqual([["fr:creme fraiche", ["cream", "creme_fraiche"]]]);

    expect(byLangName.get("fr:lait")?.map((owner) => owner.key)).toEqual(["milk"]);
    expect(byLangName.get("fr:lait de coco")?.map((owner) => owner.key)).toEqual(["coconut_milk"]);
    expect(byLangName.get("fi:maito")?.map((owner) => owner.key)).toEqual(["milk"]);
    expect(byLangName.get("fi:kookosmaito")?.map((owner) => owner.key)).toEqual(["coconut_milk"]);
    expect(byLangName.get("fi:kaurajuoma")?.map((owner) => owner.key)).toEqual(["oat_milk"]);
    expect(byLangName.get("fi:paprika")?.map((owner) => owner.key)).toEqual(["bell_pepper"]);
    expect(byLangName.get("fi:paprikajauhe")?.map((owner) => owner.key)).toEqual(["paprika"]);
    expect(byLangName.get("fi:kananmuna")?.map((owner) => owner.key)).toEqual(["egg"]);
  });

  it("mark every v0 conversion as a draft for owner review", () => {
    const sources = readCatalogSeed().ingredients.flatMap((record) =>
      record.conversions.map((conversion) => conversion.source),
    );
    expect(new Set(sources)).toEqual(new Set(["draft"]));
  });

  it("reject a key that is not a lower-case slug", () => {
    expect(() => parseCatalogSeed(withIngredient(ingredient({ key: "Red-Pepper" })))).toThrow(
      /ingredients\.jsonl:\d+: key: must be a lower-case English slug/,
    );
  });

  it("reject a duplicate key", () => {
    expect(() => parseCatalogSeed(withIngredient(ingredient({ key: "tomato" })))).toThrow(
      /duplicate ingredient key tomato/,
    );
  });

  it("reject indirect parent cycles", () => {
    const pair = [
      ingredient({ key: "zz_root", parentKey: "zz_leaf" }),
      ingredient({ key: "zz_leaf", parentKey: "zz_root" }),
    ];
    expect(() => parseCatalogSeed(withIngredient(pair.join("\n")))).toThrow(/parent cycle/);
  });

  it("reject unknown references", () => {
    const record = ingredient({
      parentKey: "nope",
      categoryKey: "nope",
      defaultUnitId: "furlong",
      conversions: [{ unitId: "furlong", gramsPerUnit: 1, source: "draft", confidence: 0.5 }],
    });
    const run = () => parseCatalogSeed(withIngredient(record));
    expect(run).toThrow(/unknown categoryKey nope/);
    expect(run).toThrow(/unknown parentKey nope/);
    expect(run).toThrow(/unknown defaultUnitId furlong/);
    expect(run).toThrow(/unknown conversion unit furlong/);
  });

  it("reject two primary names in one language and names equal after normalization", () => {
    const record = ingredient({
      aliases: [
        { lang: "fr", name: "Crème", kind: "label", isPrimary: true },
        { lang: "fr", name: "creme", kind: "alias", isPrimary: true },
      ],
    });
    const run = () => parseCatalogSeed(withIngredient(record));
    expect(run).toThrow(/needs exactly one primary fr name/);
    expect(run).toThrow(/duplicate name of ingredient zz_test fr:creme/);
  });

  it("reject conflicting primary names across different ingredients after normalization", () => {
    const conflicts = [
      ingredient({
        key: "zz_oil",
        aliases: [{ lang: "fi", name: "  Oliivioljy ", kind: "label", isPrimary: true }],
      }),
      ingredient({
        key: "zz_milk",
        aliases: [{ lang: "fr", name: "LAIT", kind: "label", isPrimary: true }],
      }),
      ingredient({
        key: "zz_a",
        aliases: [{ lang: "fi", name: "Kana  filee", kind: "label", isPrimary: true }],
      }),
      ingredient({
        key: "zz_b",
        aliases: [{ lang: "fi", name: "kana filee", kind: "label", isPrimary: true }],
      }),
    ];
    const run = () => parseCatalogSeed(withIngredient(conflicts.join("\n")));
    expect(run).toThrow(
      /conflicting primary name fi:oliivioljy across ingredients olive_oil, zz_oil/,
    );
    expect(run).toThrow(/conflicting primary name fr:lait across ingredients milk, zz_milk/);
    expect(run).toThrow(/conflicting primary name fi:kana filee across ingredients zz_a, zz_b/);
  });

  it("allow a shared alias across different ingredients when non-primary or in another language", () => {
    const allowed = [
      ingredient({
        key: "zz_shared_non_primary",
        aliases: [
          { lang: "fi", name: "zz maitotuote", kind: "label", isPrimary: true },
          { lang: "fi", name: "maito", kind: "alias", isPrimary: false },
          { lang: "fi", name: "zz yhteinen", kind: "alias", isPrimary: false },
        ],
      }),
      ingredient({
        key: "zz_shared_non_primary_two",
        aliases: [
          { lang: "fi", name: "zz toinen tuote", kind: "label", isPrimary: true },
          { lang: "fi", name: "zz yhteinen", kind: "alias", isPrimary: false },
        ],
      }),
      ingredient({
        key: "zz_cross_lang_en",
        aliases: [{ lang: "en", name: "zz homonym", kind: "label", isPrimary: true }],
      }),
      ingredient({
        key: "zz_cross_lang_fi",
        aliases: [{ lang: "fi", name: "zz homonym", kind: "label", isPrimary: true }],
      }),
    ];
    expect(() => parseCatalogSeed(withIngredient(allowed.join("\n")))).not.toThrow();
  });

  it("reject blank alias names", () => {
    const record = ingredient({
      aliases: [{ lang: "fi", name: "   ", kind: "label", isPrimary: true }],
    });
    expect(() => parseCatalogSeed(withIngredient(record))).toThrow(/blank fi alias name/);
  });

  it("reject a malformed catalog version", () => {
    const manifest = JSON.stringify({ catalogVersion: "v1", sources: [] });
    expect(() => parseCatalogSeed({ ...realFiles, manifest })).toThrow(/must be YYYY.MM.n/);
  });
});
