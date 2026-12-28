import { z } from "zod";
import { collectionSummarySchema, seasonSchema, tagSummarySchema } from "./library";
import { recipeSummarySchema } from "./recipe";
import { defineRoute } from "./route";

const DIET_FLAGS = {
  VEGETARIAN: "vegetarian",
  VEGAN: "vegan",
  DAIRY_FREE: "dairy_free",
  GLUTEN_FREE: "gluten_free",
} as const;

const VIBE_TAGS = {
  COMFORT: "comfort",
  SPICY: "spicy",
  LIGHT: "light",
  FRESH: "fresh",
  BUDGET: "budget",
  WARM: "warm",
  CREAMY: "creamy",
} as const;

const COURSE_TAGS = {
  MAIN: "main",
  DESSERT: "dessert",
  SOUP: "soup",
  SALAD: "salad",
  APPETIZER: "appetizer",
  BREAKFAST: "breakfast",
} as const;

const dietFlagSchema = z.enum(DIET_FLAGS);
const vibeTagSchema = z.enum(VIBE_TAGS);
const courseTagSchema = z.enum(COURSE_TAGS);

const parsedSearchIntentSchema = z.object({
  includeIngredients: z.array(z.object({ id: z.uuid(), key: z.string(), label: z.string() })),
  excludeIngredients: z.array(z.object({ id: z.uuid(), key: z.string(), label: z.string() })),
  dietFlags: z.array(dietFlagSchema),
  maxTotalMin: z.number().int().positive().nullable(),
  isQuick: z.boolean(),
  courses: z.array(courseTagSchema),
  seasons: z.array(seasonSchema),
  vibes: z.array(vibeTagSchema),
});

const searchIngredientHitSchema = z.object({
  id: z.uuid(),
  key: z.string(),
  name: z.string(),
  recipeCount: z.number().int().nonnegative(),
});

export const globalSearchResponseSchema = z.object({
  recipes: z.array(recipeSummarySchema),
  ingredients: z.array(searchIngredientHitSchema),
  tags: z.array(tagSummarySchema),
  collections: z.array(collectionSummarySchema),
  parsedIntent: parsedSearchIntentSchema,
});

export type GlobalSearchResponse = z.infer<typeof globalSearchResponseSchema>;

const queryBool = z
  .union([z.boolean(), z.enum(["true", "false"]).transform((value) => value === "true")])
  .optional();

export const globalSearch = defineRoute({
  method: "GET",
  path: "/v1/search",
  auth: "any",
  query: z.object({
    q: z.string().trim().max(300).default(""),
    lang: z.enum(["fr", "en", "fi"]).default("fr"),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    favorite: queryBool,
    toCook: queryBool,
    maxTime: z.coerce.number().int().positive().max(1440).optional(),
    minRating: z.coerce.number().int().min(1).max(5).optional(),
    season: seasonSchema.optional(),
    collectionId: z.uuid().optional(),
    tagId: z.uuid().optional(),
    cuisine: z.string().trim().min(1).max(100).optional(),
    ingredientId: z.uuid().optional(),
  }),
  response: globalSearchResponseSchema,
});
