import { z } from "zod";
import { defineRoute } from "./route";

const TAG_KINDS = {
  USER: "user",
  SEASON: "season",
} as const;

export const SEASONS = {
  SPRING: "spring",
  SUMMER: "summer",
  AUTUMN: "autumn",
  WINTER: "winter",
} as const;

export const tagKindSchema = z.enum(TAG_KINDS);
export const seasonSchema = z.enum(SEASONS);

export type Season = z.infer<typeof seasonSchema>;

export const tagRefSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: tagKindSchema,
});

export const tagSummarySchema = tagRefSchema.extend({
  recipeCount: z.number().int().nonnegative(),
});

export const collectionRefSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  emoji: z.string().nullable(),
});

export const collectionSummarySchema = collectionRefSchema.extend({
  recipeCount: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const cookLogSchema = z.object({
  id: z.uuid(),
  recipeId: z.uuid(),
  cookedAt: z.iso.datetime(),
  rating: z.number().int().min(1).max(5).nullable(),
  note: z.string().max(2000).nullable(),
  servings: z.int32().positive().nullable(),
});

export const libraryFacetsSchema = z.object({
  counts: z.object({
    all: z.number().int().nonnegative(),
    favorites: z.number().int().nonnegative(),
    toCook: z.number().int().nonnegative(),
    recent: z.number().int().nonnegative(),
  }),
  cuisines: z.array(z.string()),
  tags: z.array(tagSummarySchema),
  collections: z.array(collectionSummarySchema),
});

export type TagSummary = z.infer<typeof tagSummarySchema>;
export type CollectionSummary = z.infer<typeof collectionSummarySchema>;

const idParams = z.object({ id: z.uuid() });

export const getLibraryFacets = defineRoute({
  method: "GET",
  path: "/v1/library/facets",
  auth: "any",
  response: libraryFacetsSchema,
});

export const listCollections = defineRoute({
  method: "GET",
  path: "/v1/collections",
  auth: "any",
  response: z.object({ items: z.array(collectionSummarySchema) }),
});

export const createCollection = defineRoute({
  method: "POST",
  path: "/v1/collections",
  auth: "any",
  status: 201,
  body: z.object({
    name: z.string().trim().min(1).max(80),
    emoji: z.string().trim().min(1).max(16).nullable().optional(),
  }),
  response: collectionSummarySchema,
});

export const updateCollection = defineRoute({
  method: "PATCH",
  path: "/v1/collections/:id",
  auth: "any",
  params: idParams,
  body: z.object({
    name: z.string().trim().min(1).max(80).optional(),
    emoji: z.string().trim().min(1).max(16).nullable().optional(),
  }),
  response: collectionSummarySchema,
});

export const deleteCollection = defineRoute({
  method: "DELETE",
  path: "/v1/collections/:id",
  auth: "any",
  status: 204,
  params: idParams,
  response: z.void(),
});

export const listTags = defineRoute({
  method: "GET",
  path: "/v1/tags",
  auth: "any",
  response: z.object({ items: z.array(tagSummarySchema) }),
});

export const createTag = defineRoute({
  method: "POST",
  path: "/v1/tags",
  auth: "any",
  status: 201,
  body: z.object({
    name: z.string().trim().min(1).max(60),
  }),
  response: tagSummarySchema,
});

export const patchRecipeFlags = defineRoute({
  method: "PATCH",
  path: "/v1/recipes/:id/flags",
  auth: "any",
  params: idParams,
  body: z.object({
    isFavorite: z.boolean().optional(),
    toCook: z.boolean().optional(),
    rating: z.number().int().min(1).max(5).nullable().optional(),
  }),
  response: z.object({
    id: z.uuid(),
    isFavorite: z.boolean(),
    toCook: z.boolean(),
    rating: z.number().int().min(1).max(5).nullable(),
  }),
});

export const setRecipeCollections = defineRoute({
  method: "PUT",
  path: "/v1/recipes/:id/collections",
  auth: "any",
  params: idParams,
  body: z.object({
    collectionIds: z.array(z.uuid()).max(50),
  }),
  response: z.object({
    collectionIds: z.array(z.uuid()),
  }),
});

export const setRecipeTags = defineRoute({
  method: "PUT",
  path: "/v1/recipes/:id/tags",
  auth: "any",
  params: idParams,
  body: z.object({
    tagIds: z.array(z.uuid()).max(50),
  }),
  response: z.object({
    tagIds: z.array(z.uuid()),
  }),
});

export const listCookLogs = defineRoute({
  method: "GET",
  path: "/v1/recipes/:id/cook-logs",
  auth: "any",
  params: idParams,
  response: z.object({ items: z.array(cookLogSchema) }),
});

export const createCookLog = defineRoute({
  method: "POST",
  path: "/v1/recipes/:id/cook-logs",
  auth: "any",
  status: 201,
  params: idParams,
  body: z.object({
    rating: z.number().int().min(1).max(5).nullable().optional(),
    note: z.string().trim().max(2000).nullable().optional(),
    servings: z.int32().positive().nullable().optional(),
  }),
  response: cookLogSchema,
});
