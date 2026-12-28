import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CATALOG_KEY_PATTERN,
  qtyOriginSchema,
  type RecipeWrite,
  recipeWriteSchema,
  sourceKindSchema,
} from "@forkcast/core/contracts";
import { z } from "zod";
import { catalogId, findSeedDir, parseJsonl } from "../../../../catalog/exposed";

const keySchema = z.string().regex(CATALOG_KEY_PATTERN);
const minutes = z.number().int().nonnegative().nullable().default(null);

/** A dev recipe line: catalog links by key, and defaults that keep the file readable. */
const devLineSchema = z.object({
  rawText: z.string().min(1),
  nameText: z.string(),
  note: z.string().nullable().default(null),
  quantityMin: z.number().positive().nullable().default(null),
  quantityMax: z.number().positive().nullable().default(null),
  unitId: z.string().min(1).nullable().default(null),
  qtyOrigin: qtyOriginSchema.optional(),
  optional: z.boolean().default(false),
  ingredientKey: keySchema.optional(),
});

const devRecipeRecordSchema = z.object({
  key: keySchema,
  title: z.string().min(1),
  language: z.string().default("fr"),
  description: z.string().nullable().default(null),
  cuisine: z.string().nullable().default(null),
  servings: z.number().int().positive().nullable(),
  servingsEstimated: z.boolean().default(false),
  times: z.object({ prepMin: minutes, cookMin: minutes, totalMin: minutes }),
  timesEstimated: z.boolean().default(false),
  groups: z.array(
    z.object({ title: z.string().nullable().default(null), lines: z.array(devLineSchema) }),
  ),
  steps: z.array(
    z.object({ text: z.string().min(1), durationSec: z.number().int().nullable().default(null) }),
  ),
  source: z
    .object({
      kind: sourceKindSchema.nullable(),
      url: z.url().nullable(),
      author: z.string().nullable(),
    })
    .default({ kind: null, url: null, author: null }),
});

export type DevRecipeRecord = z.infer<typeof devRecipeRecordSchema>;

/** The `RecipeWrite` a dev record stands for, checked against the contract. */
export const toRecipeWrite = (record: DevRecipeRecord): RecipeWrite =>
  recipeWriteSchema.parse({
    ...record,
    groups: record.groups.map((group) => ({
      title: group.title,
      lines: group.lines.map(({ ingredientKey, qtyOrigin, ...line }) => ({
        ...line,
        qtyOrigin: qtyOrigin ?? (line.quantityMin === null ? "unspecified" : "source"),
        ingredientId: ingredientKey === undefined ? null : catalogId("ingredient", ingredientKey),
        matchStatus: ingredientKey === undefined ? "unmatched" : "manual",
        matchConfidence: ingredientKey === undefined ? null : 1,
      })),
    })),
    origin: "manual",
    imageAssetId: null,
  });

export const readDevRecipes = (seedDir: string = findSeedDir()): DevRecipeRecord[] =>
  parseJsonl(
    readFileSync(join(seedDir, "dev-recipes.jsonl"), "utf8"),
    devRecipeRecordSchema,
    "dev-recipes.jsonl",
  );
