import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  aliasKindSchema,
  CATALOG_KEY_PATTERN,
  catalogLangSchema,
  conversionSourceSchema,
  unitSchema,
} from "@forkcast/core/contracts";
import { type ZodType, z } from "zod";
import { normalizeName } from "../domain/catalog-id";

const keySchema = z.string().regex(CATALOG_KEY_PATTERN, "must be a lower-case English slug");

const manifestSchema = z.object({
  catalogVersion: z.string().regex(/^\d{4}\.\d{2}\.\d+$/, "must be YYYY.MM.n"),
  sources: z.array(z.object({ name: z.string().min(1), licence: z.string().min(1), url: z.url() })),
});

const unitRecordSchema = unitSchema.extend({
  id: z.string().regex(/^[a-z][a-z0-9_]*$/),
});

const categoryRecordSchema = z.object({
  key: keySchema,
  aisleOrder: z.number().int().nonnegative(),
});

const ingredientRecordSchema = z.object({
  key: keySchema,
  parentKey: keySchema.optional(),
  categoryKey: keySchema,
  defaultUnitId: z.string().min(1).optional(),
  aliases: z
    .array(
      z.object({
        lang: catalogLangSchema,
        name: z.string().min(1),
        kind: aliasKindSchema,
        isPrimary: z.boolean(),
      }),
    )
    .min(1),
  conversions: z.array(
    z.object({
      unitId: z.string().min(1),
      gramsPerUnit: z.number().positive(),
      source: conversionSourceSchema,
      confidence: z.number().min(0).max(1),
    }),
  ),
});

type UnitRecord = z.infer<typeof unitRecordSchema>;
type CategoryRecord = z.infer<typeof categoryRecordSchema>;
type IngredientRecord = z.infer<typeof ingredientRecordSchema>;

export interface CatalogSeed {
  readonly manifest: z.infer<typeof manifestSchema>;
  readonly units: readonly UnitRecord[];
  readonly categories: readonly CategoryRecord[];
  readonly ingredients: readonly IngredientRecord[];
}

const formatIssues = (error: z.ZodError): string =>
  error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`).join("; ");

const parseJson = (text: string, where: string): unknown => {
  try {
    return JSON.parse(text);
  } catch (cause) {
    throw new Error(`${where}: invalid JSON (${cause instanceof Error ? cause.message : ""})`);
  }
};

const parseRecord = <S extends ZodType>(schema: S, value: unknown, where: string): z.output<S> => {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new Error(`${where}: ${formatIssues(parsed.error)}`);
  return parsed.data;
};

/** One JSON object per non-empty line, each validated with `schema`. */
export const parseJsonl = <S extends ZodType>(
  text: string,
  schema: S,
  file: string,
): z.output<S>[] =>
  text.split("\n").flatMap((line, index) => {
    if (line.trim() === "") return [];
    const where = `${file}:${index + 1}`;
    return [parseRecord(schema, parseJson(line, where), where)];
  });

const findDuplicates = (values: readonly string[]): string[] => {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return [...duplicates];
};

const normalizeSeedName = (name: string): string => normalizeName(name).replace(/\s+/g, " ");

/** Cross-record rules: unique keys, resolving references, unique primary names per language. */
const checkCatalogSeed = (seed: CatalogSeed): string[] => {
  const problems: string[] = [];
  const duplicate = (label: string, values: readonly string[]) => {
    for (const value of findDuplicates(values)) problems.push(`duplicate ${label} ${value}`);
  };
  duplicate(
    "unit id",
    seed.units.map((unit) => unit.id),
  );
  duplicate(
    "category key",
    seed.categories.map((category) => category.key),
  );
  duplicate(
    "ingredient key",
    seed.ingredients.map((ingredient) => ingredient.key),
  );

  const units = new Map(seed.units.map((unit) => [unit.id, unit]));
  const categoryKeys = new Set(seed.categories.map((category) => category.key));
  const parents = new Map(seed.ingredients.map(({ key, parentKey }) => [key, parentKey]));
  const primaryOwners = new Map<string, string[]>();

  for (const unit of seed.units) {
    duplicate(
      `alias of unit ${unit.id}`,
      unit.aliases.map((alias) => `${alias.lang}:${alias.text}`),
    );
  }
  for (const ingredient of seed.ingredients) {
    const at = `ingredient ${ingredient.key}`;
    if (!categoryKeys.has(ingredient.categoryKey)) {
      problems.push(`${at}: unknown categoryKey ${ingredient.categoryKey}`);
    }
    if (ingredient.parentKey !== undefined && !parents.has(ingredient.parentKey)) {
      problems.push(`${at}: unknown parentKey ${ingredient.parentKey}`);
    }
    const visited = new Set([ingredient.key]);
    let ancestor = ingredient.parentKey;
    while (ancestor !== undefined) {
      if (visited.has(ancestor)) {
        problems.push(`${at}: parent cycle at ${ancestor}`);
        break;
      }
      visited.add(ancestor);
      ancestor = parents.get(ancestor);
    }
    if (ingredient.defaultUnitId !== undefined && !units.has(ingredient.defaultUnitId)) {
      problems.push(`${at}: unknown defaultUnitId ${ingredient.defaultUnitId}`);
    }
    for (const alias of ingredient.aliases) {
      const normalized = normalizeSeedName(alias.name);
      if (normalized === "") {
        problems.push(`${at}: blank ${alias.lang} alias name`);
        continue;
      }
      if (alias.isPrimary) {
        const primaryKey = `${alias.lang}:${normalized}`;
        const owners = primaryOwners.get(primaryKey) ?? [];
        if (!owners.includes(ingredient.key)) owners.push(ingredient.key);
        primaryOwners.set(primaryKey, owners);
      }
    }
    duplicate(
      `name of ${at}`,
      ingredient.aliases.map((alias) => `${alias.lang}:${normalizeSeedName(alias.name)}`),
    );
    for (const lang of new Set(ingredient.aliases.map((alias) => alias.lang))) {
      const primaries = ingredient.aliases.filter(
        (alias) => alias.lang === lang && alias.isPrimary,
      );
      if (primaries.length !== 1) problems.push(`${at}: needs exactly one primary ${lang} name`);
    }
    duplicate(
      `conversion of ${at}`,
      ingredient.conversions.map((conversion) => conversion.unitId),
    );
    for (const conversion of ingredient.conversions) {
      const unit = units.get(conversion.unitId);
      if (unit === undefined) problems.push(`${at}: unknown conversion unit ${conversion.unitId}`);
      else if (unit.dimension === "mass") {
        problems.push(`${at}: a conversion to mass unit ${unit.id} is redundant`);
      }
    }
  }
  for (const [primaryKey, owners] of primaryOwners) {
    if (owners.length > 1) {
      problems.push(
        `conflicting primary name ${primaryKey} across ingredients ${owners.join(", ")}`,
      );
    }
  }
  return problems;
};

export interface CatalogSeedFiles {
  readonly manifest: string;
  readonly units: string;
  readonly categories: string;
  readonly ingredients: string;
}

/** Parses and checks the seed. Throws an error naming every problem. */
export const parseCatalogSeed = (files: CatalogSeedFiles): CatalogSeed => {
  const seed: CatalogSeed = {
    manifest: parseRecord(
      manifestSchema,
      parseJson(files.manifest, "manifest.json"),
      "manifest.json",
    ),
    units: parseJsonl(files.units, unitRecordSchema, "units.jsonl"),
    categories: parseJsonl(files.categories, categoryRecordSchema, "categories.jsonl"),
    ingredients: parseJsonl(files.ingredients, ingredientRecordSchema, "ingredients.jsonl"),
  };
  const problems = checkCatalogSeed(seed);
  if (problems.length > 0)
    throw new Error(`Catalog seed check failed:\n  ${problems.join("\n  ")}`);
  return seed;
};

/**
 * `database/seed` next to the running code: `apps/server` from source, the image root from
 * `dist/`. Walks up from this module until it finds the manifest.
 */
export const findSeedDir = (from: string = import.meta.url): string => {
  let dir = dirname(fileURLToPath(from));
  for (;;) {
    const candidate = join(dir, "database", "seed");
    if (existsSync(join(candidate, "manifest.json"))) return candidate;
    const parent = dirname(dir);
    if (parent === dir) throw new Error("Cannot find database/seed/manifest.json");
    dir = parent;
  }
};

export const readCatalogSeed = (seedDir: string = findSeedDir()): CatalogSeed => {
  const read = (file: string) => readFileSync(join(seedDir, file), "utf8");
  return parseCatalogSeed({
    manifest: read("manifest.json"),
    units: read("units.jsonl"),
    categories: read("categories.jsonl"),
    ingredients: read("ingredients.jsonl"),
  });
};
