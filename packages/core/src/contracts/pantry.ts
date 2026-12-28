import { z } from "zod";
import { defineRoute } from "./route";
import { globalSearch, globalSearchResponseSchema } from "./search";
import { SHOPPING_UNITS } from "./shopping";

export const MAX_PANTRY_ITEMS = 40;
const FOOD_CONFIDENCE = { CLEAR: "clear", UNCERTAIN: "uncertain" } as const;
const PANTRY_STATUS = {
  ENOUGH: "enough",
  SHORT: "short",
  MISSING: "missing",
  CHECK: "check",
} as const;
const food = z.object({
  name: z.string().trim().min(1).max(100),
  quantity: z.number().positive().max(100000).nullable(),
  unit: z.enum(SHOPPING_UNITS).nullable(),
});
const paired = (item: z.infer<typeof food>) => (item.quantity === null) === (item.unit === null);
export const fridgeScanSchema = z.object({
  items: z
    .array(food.extend({ confidence: z.enum(FOOD_CONFIDENCE) }).refine(paired))
    .max(MAX_PANTRY_ITEMS),
});
export type FridgeScan = z.infer<typeof fridgeScanSchema>;
export const scanFridge = defineRoute({
  method: "POST",
  path: "/v1/search/fridge",
  auth: "any",
  transport: "multipart",
  response: fridgeScanSchema,
});

export const pantrySchema = z.object({
  items: z
    .array(food.extend({ priority: z.boolean() }).refine(paired))
    .min(1)
    .max(MAX_PANTRY_ITEMS),
  servings: z.int().min(1).max(24).nullable(),
  includeOptional: z.boolean(),
});
export type Pantry = z.infer<typeof pantrySchema>;
const pantryNeed = z.object({
  name: z.string().min(1),
  status: z.enum(PANTRY_STATUS),
  priority: z.boolean(),
  shortfall: z.object({ quantity: z.number().positive(), unit: z.enum(SHOPPING_UNITS) }).nullable(),
});
export type PantryNeed = z.infer<typeof pantryNeed>;
export const searchPantry = defineRoute({
  method: "POST",
  path: "/v1/search/pantry",
  auth: "any",
  body: globalSearch.query.extend({ pantry: pantrySchema, readyOnly: z.boolean().default(false) }),
  response: globalSearchResponseSchema.extend({
    coverage: z.record(z.uuid(), z.array(pantryNeed)),
  }),
});
