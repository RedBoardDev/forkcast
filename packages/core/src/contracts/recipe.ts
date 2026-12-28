import { type ZodType, z } from "zod";
import { collectionRefSchema, seasonSchema, tagRefSchema } from "./library";
import { listQuerySchema, pageSchema } from "./list";
import { defineRoute } from "./route";
import { httpUrlSchema } from "./url";

export const QTY_ORIGINS = {
  SOURCE: "source",
  ESTIMATED: "estimated",
  UNSPECIFIED: "unspecified",
} as const;

export const MATCH_STATUSES = {
  MATCHED: "matched",
  AMBIGUOUS: "ambiguous",
  UNMATCHED: "unmatched",
  MANUAL: "manual",
} as const;

export const RECIPE_ORIGINS = {
  CAPTURED: "captured",
  MANUAL: "manual",
  AI_GENERATED: "ai_generated",
  ADOPTED: "adopted",
} as const;

export const SOURCE_KINDS = {
  WEB: "web",
  SOCIAL: "social",
  BOOK: "book",
  PERSON: "person",
  OTHER: "other",
} as const;

const RECIPE_SCOPES = {
  PERSONAL: "personal",
  CATALOG: "catalog",
} as const;

export const RECIPE_SORTS = {
  RECENT: "recent",
  TITLE: "title",
  RATING: "rating",
  QUICKEST: "quickest",
  COOKED: "cooked",
  RELEVANCE: "relevance",
} as const;

const RECIPE_REVISION_KINDS = {
  CREATE: "create",
  EDIT: "edit",
  CAPTURE: "capture",
  REIMPORT: "reimport",
  ADOPT: "adopt",
} as const;

export const qtyOriginSchema = z.enum(QTY_ORIGINS);
export const matchStatusSchema = z.enum(MATCH_STATUSES);
export const recipeOriginSchema = z.enum(RECIPE_ORIGINS);
export const sourceKindSchema = z.enum(SOURCE_KINDS);
export const recipeScopeSchema = z.enum(RECIPE_SCOPES);
const recipeSortSchema = z.enum(RECIPE_SORTS);
const recipeRevisionKindSchema = z.enum(RECIPE_REVISION_KINDS);
export type RecipeSort = z.infer<typeof recipeSortSchema>;
export type RecipeRevisionKind = z.infer<typeof recipeRevisionKindSchema>;

// Match NUMERIC(12,4) so a successful write never rounds a positive quantity to zero.
export const MIN_RECIPE_QUANTITY = 0.0001;
export const MAX_RECIPE_QUANTITY = 99_999_999.9999;
const quantity = z.number().min(MIN_RECIPE_QUANTITY).max(MAX_RECIPE_QUANTITY).nullable();

export const RECIPE_LIMITS = {
  title: 300,
  description: 5000,
  cuisine: 100,
  yieldLabel: 120,
  author: 200,
  groups: 50,
  groupTitle: 200,
  linesPerGroup: 200,
  rawText: 500,
  nameText: 200,
  note: 500,
  unitRaw: 100,
  steps: 200,
  sectionTitle: 200,
  stepText: 5000,
} as const;

const sharedLineFields = {
  /** Source wording, always kept. */
  rawText: z.string().min(1).max(RECIPE_LIMITS.rawText),
  /** Ingredient name as written. */
  nameText: z.string().max(RECIPE_LIMITS.nameText),
  note: z.string().max(RECIPE_LIMITS.note).nullable(),
  /** Null means "to taste" or unspecified: never scaled nor aggregated. */
  quantityMin: quantity,
  /** Set for ranges only. */
  quantityMax: quantity,
  /** Canonical `unit.id`. An unknown unit stays in `unitRaw` and `rawText`. */
  unitId: z.string().min(1).nullable(),
  qtyOrigin: qtyOriginSchema,
  optional: z.boolean(),
  ingredientId: z.uuid().nullable(),
  matchStatus: matchStatusSchema,
  matchConfidence: z.number().min(0).max(1).nullable(),
};

const lineInputFields = {
  ...sharedLineFields,
  /** Raw unrecognized unit wording when no canonical `unitId` matches. */
  unitRaw: z.string().max(RECIPE_LIMITS.unitRaw).nullable().default(null),
  /** Size of a single container/pack (e.g. 400 in "2 x 400 g cans"). */
  packSize: quantity.default(null),
  /** Canonical `unit.id` for `packSize`. Requires `packSize`. */
  packUnitId: z.string().min(1).nullable().default(null),
};

const lineViewFields = {
  ...sharedLineFields,
  unitRaw: z.string().max(RECIPE_LIMITS.unitRaw).nullable(),
  packSize: quantity,
  packUnitId: z.string().min(1).nullable(),
};

type QuantityRange = { quantityMin: number | null; quantityMax: number | null };
type PackFields = { packSize: number | null; packUnitId: string | null };

const validRange = (line: QuantityRange): boolean =>
  line.quantityMax === null || (line.quantityMin !== null && line.quantityMax >= line.quantityMin);

const rangeIssue = {
  message: "quantityMax needs a quantityMin and must be greater than or equal to it",
  path: ["quantityMax"],
};

const validPack = (line: PackFields): boolean => line.packUnitId === null || line.packSize !== null;

const packIssue = {
  message: "packUnitId requires packSize",
  path: ["packUnitId"],
};

/** A line as the client sends it. `key` is optional on create and preserved on edits. */
export const lineInputSchema = z
  .object({
    key: z.uuid().optional(),
    ...lineInputFields,
  })
  .refine(validRange, rangeIssue)
  .refine(validPack, packIssue);

const lineSchema = z
  .object({
    /** Stable logical key of the stored line. */
    key: z.uuid(),
    ...lineViewFields,
  })
  .refine(validRange, rangeIssue)
  .refine(validPack, packIssue);

export type LineInput = z.infer<typeof lineInputSchema>;
export type Line = z.infer<typeof lineSchema>;

const groupInputSchema = z.object({
  key: z.uuid().optional(),
  title: z.string().max(RECIPE_LIMITS.groupTitle).nullable(),
  lines: z.array(lineInputSchema).max(RECIPE_LIMITS.linesPerGroup),
});

const groupSchema = z.object({
  key: z.uuid(),
  title: z.string().max(RECIPE_LIMITS.groupTitle).nullable(),
  lines: z.array(lineSchema).max(RECIPE_LIMITS.linesPerGroup),
});

export type GroupInput = z.infer<typeof groupInputSchema>;

export const stepInputSchema = z.object({
  key: z.uuid().optional(),
  sectionTitle: z.string().max(RECIPE_LIMITS.sectionTitle).nullable().default(null),
  text: z.string().min(1).max(RECIPE_LIMITS.stepText),
  durationSec: z.int32().nonnegative().nullable(),
});

const stepSchema = z.object({
  key: z.uuid(),
  sectionTitle: z.string().max(RECIPE_LIMITS.sectionTitle).nullable(),
  text: z.string().min(1).max(RECIPE_LIMITS.stepText),
  durationSec: z.int32().nonnegative().nullable(),
});

export type StepInput = z.infer<typeof stepInputSchema>;

const minutes = z.int32().nonnegative().nullable();

const recipeShape = <G extends ZodType, S extends ZodType, Y extends ZodType>(
  group: G,
  step: S,
  yieldLabel: Y,
) => ({
  title: z.string().min(1).max(RECIPE_LIMITS.title),
  /** BCP-47 tag. */
  language: z.string().regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/),
  description: z.string().max(RECIPE_LIMITS.description).nullable(),
  cuisine: z.string().max(RECIPE_LIMITS.cuisine).nullable(),
  /** Null means unknown. */
  servings: z.int32().positive().nullable(),
  servingsEstimated: z.boolean(),
  /** Free-text yield label (e.g. "45 cookies", "2 cakes"). */
  yieldLabel,
  times: z.object({ prepMin: minutes, cookMin: minutes, totalMin: minutes }),
  timesEstimated: z.boolean(),
  /** A recipe without headings has one untitled group. */
  groups: z.array(group).max(RECIPE_LIMITS.groups),
  steps: z.array(step).max(RECIPE_LIMITS.steps),
  source: z.object({
    kind: sourceKindSchema.nullable(),
    url: httpUrlSchema.nullable(),
    author: z.string().max(RECIPE_LIMITS.author).nullable(),
  }),
  origin: recipeOriginSchema,
  imageAssetId: z.uuid().nullable(),
});

/** `RecipeWrite` body of `POST /v1/recipes`. */
export const recipeWriteSchema = z.object({
  ...recipeShape(
    groupInputSchema,
    stepInputSchema,
    z.string().max(RECIPE_LIMITS.yieldLabel).nullable().default(null),
  ),
  tagIds: z.array(z.uuid()).max(50).optional(),
  collectionIds: z.array(z.uuid()).max(50).optional(),
});

/** `PATCH /v1/recipes/{id}` replaces the whole recipe, guarded by its current `version`. */
export const recipePatchSchema = recipeWriteSchema.extend({
  version: z.int32().positive(),
});

const recipeSchema = z.object(
  recipeShape(groupSchema, stepSchema, z.string().max(RECIPE_LIMITS.yieldLabel).nullable()),
);

export const recipeViewSchema = recipeSchema.extend({
  id: z.uuid(),
  version: z.int32().positive(),
  scope: recipeScopeSchema,
  imageThumbhash: z.string().nullable().optional(),
  rating: z.number().int().min(1).max(5).nullable(),
  isFavorite: z.boolean(),
  toCook: z.boolean(),
  cookCount: z.int32().nonnegative(),
  lastCookedAt: z.iso.datetime().nullable(),
  tags: z.array(tagRefSchema),
  collections: z.array(collectionRefSchema),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const recipeSummarySchema = z.object({
  id: z.uuid(),
  title: z.string(),
  cuisine: z.string().nullable(),
  servings: z.int32().positive().nullable(),
  totalMin: z.int32().nonnegative().nullable(),
  rating: z.number().int().min(1).max(5).nullable(),
  isFavorite: z.boolean(),
  toCook: z.boolean(),
  cookCount: z.int32().nonnegative(),
  sourceKind: sourceKindSchema.nullable(),
  imageAssetId: z.uuid().nullable(),
  imageThumbhash: z.string().nullable().optional(),
  tags: z.array(tagRefSchema),
  collectionIds: z.array(z.uuid()),
  updatedAt: z.iso.datetime(),
});

export type RecipeWrite = z.infer<typeof recipeWriteSchema>;
export type RecipePatch = z.infer<typeof recipePatchSchema>;
export type RecipeView = z.infer<typeof recipeViewSchema>;
export type RecipeSummary = z.infer<typeof recipeSummarySchema>;

const recipeParams = z.object({ id: z.uuid() });

const queryBool = z
  .union([z.boolean(), z.enum(["true", "false"]).transform((value) => value === "true")])
  .optional();

export const listRecipes = defineRoute({
  method: "GET",
  path: "/v1/recipes",
  auth: "any",
  query: listQuerySchema.extend({
    sort: recipeSortSchema.default("recent"),
    q: z.string().trim().max(200).optional(),
    favorite: queryBool,
    toCook: queryBool,
    collectionId: z.uuid().optional(),
    tagId: z.uuid().optional(),
    ingredientId: z.uuid().optional(),
    season: seasonSchema.optional(),
    cuisine: z.string().trim().min(1).max(RECIPE_LIMITS.cuisine).optional(),
    maxTime: z.coerce.number().int().positive().max(1440).optional(),
    minRating: z.coerce.number().int().min(1).max(5).optional(),
  }),
  response: pageSchema(recipeSummarySchema),
});

export const getRecipe = defineRoute({
  method: "GET",
  path: "/v1/recipes/:id",
  auth: "any",
  params: recipeParams,
  response: recipeViewSchema,
});

export const createRecipe = defineRoute({
  method: "POST",
  path: "/v1/recipes",
  auth: "any",
  status: 201,
  body: recipeWriteSchema,
  response: recipeViewSchema,
});

export const updateRecipe = defineRoute({
  method: "PATCH",
  path: "/v1/recipes/:id",
  auth: "any",
  params: recipeParams,
  body: recipePatchSchema,
  response: recipeViewSchema,
});

export const deleteRecipe = defineRoute({
  method: "DELETE",
  path: "/v1/recipes/:id",
  auth: "any",
  status: 204,
  params: recipeParams,
  response: z.void(),
});
