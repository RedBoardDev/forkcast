import { z } from "zod";
import { pageSchema } from "./list";
import { matchStatusSchema, qtyOriginSchema, RECIPE_LIMITS } from "./recipe";
import { defineRoute } from "./route";

/** Seeded catalog rows get a UUIDv5 of `<kind>:<key>` under this namespace. Never change it. */
export const CATALOG_ID_NAMESPACE = "b8a3f5d2-6c1e-4f7a-9d2b-3e8c0a1f4b67";

/** Immutable English slug of a catalog row (ingredient, category). */
export const CATALOG_KEY_PATTERN = /^[a-z0-9]+(_[a-z0-9]+)*$/;

export const UNIT_DIMENSIONS = {
  MASS: "mass",
  VOLUME: "volume",
  COUNT: "count",
  OTHER: "other",
} as const;

/** A unit without a system (piece, pinch, clove) is used everywhere. */
const UNIT_SYSTEMS = {
  METRIC: "metric",
  US: "us",
  FI: "fi",
} as const;

const CATALOG_LANGS = {
  FR: "fr",
  EN: "en",
  FI: "fi",
  UND: "und",
} as const;

export const INGREDIENT_ORIGINS = {
  SEED: "seed",
  USER: "user",
  AI: "ai",
} as const;

export const INGREDIENT_STATUSES = {
  ACTIVE: "active",
  PROVISIONAL: "provisional",
  DEPRECATED: "deprecated",
} as const;

export const ALIAS_KINDS = {
  LABEL: "label",
  ALIAS: "alias",
  PLURAL: "plural",
  MISSPELLING: "misspelling",
} as const;

export const ALIAS_SOURCES = {
  SEED: "seed",
  USER: "user",
  AI: "ai",
} as const;

/** `draft` marks a value the owner has not reviewed yet. */
const CONVERSION_SOURCES = {
  DRAFT: "draft",
  USDA: "usda",
  USER: "user",
} as const;

const unitDimensionSchema = z.enum(UNIT_DIMENSIONS);
const unitSystemSchema = z.enum(UNIT_SYSTEMS);
export const catalogLangSchema = z.enum(CATALOG_LANGS);
export const aliasKindSchema = z.enum(ALIAS_KINDS);
export const conversionSourceSchema = z.enum(CONVERSION_SOURCES);

export type UnitDimension = z.infer<typeof unitDimensionSchema>;

const unitAliasSchema = z.object({
  lang: catalogLangSchema,
  text: z.string().min(1),
  isDisplay: z.boolean(),
  isAbbrev: z.boolean(),
});

export const unitSchema = z.object({
  id: z.string().min(1),
  dimension: unitDimensionSchema,
  /** Factor to the dimension's base unit: g, ml, or 1. */
  toBase: z.number().positive(),
  system: unitSystemSchema.nullable(),
  aliases: z.array(unitAliasSchema),
});

export type Unit = z.infer<typeof unitSchema>;

/** The unit table is small: one page with every unit, `nextCursor` always null. */
export const listUnits = defineRoute({
  method: "GET",
  path: "/v1/units",
  auth: "any",
  response: pageSchema(unitSchema),
});

const ingredientMatchCandidateSchema = z.object({
  id: z.uuid(),
  key: z.string().min(1),
  label: z.string().min(1),
  categoryKey: z.string().nullable(),
  score: z.number().min(0).max(1),
  exact: z.boolean(),
});

export const rememberIngredient = defineRoute({
  method: "POST",
  path: "/v1/ingredients/names",
  auth: "any",
  body: z.object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .regex(/^\p{L}[\p{L}\p{M}0-9 '’.-]*$/u),
    lang: catalogLangSchema,
    ingredientId: z.uuid().nullable(),
  }),
  response: ingredientMatchCandidateSchema,
});

export const parsedIngredientMatchSchema = z.object({
  rawText: z.string().min(1).max(RECIPE_LIMITS.rawText),
  nameText: z.string().max(RECIPE_LIMITS.nameText),
  note: z.string().max(RECIPE_LIMITS.note).nullable(),
  quantityMin: z.number().positive().nullable(),
  quantityMax: z.number().positive().nullable(),
  unitId: z.string().min(1).nullable(),
  unitRaw: z.string().max(RECIPE_LIMITS.unitRaw).nullable(),
  packSize: z.number().positive().nullable(),
  packUnitId: z.string().min(1).nullable(),
  qtyOrigin: qtyOriginSchema,
  optional: z.boolean(),
  candidates: z.array(ingredientMatchCandidateSchema).max(3),
  bestMatchId: z.uuid().nullable(),
  matchStatus: matchStatusSchema,
});

export const matchIngredientsRequestSchema = z.object({
  lines: z.array(z.string().min(1).max(RECIPE_LIMITS.rawText)).min(1).max(100),
  language: z.string().min(1).max(32).optional(),
});

export const matchIngredientsResponseSchema = z.object({
  items: z.array(parsedIngredientMatchSchema),
});

export type IngredientMatchCandidate = z.infer<typeof ingredientMatchCandidateSchema>;
export type ParsedIngredientMatch = z.infer<typeof parsedIngredientMatchSchema>;

export const matchIngredients = defineRoute({
  method: "POST",
  path: "/v1/ingredients/match",
  auth: "any",
  body: matchIngredientsRequestSchema,
  response: matchIngredientsResponseSchema,
});
