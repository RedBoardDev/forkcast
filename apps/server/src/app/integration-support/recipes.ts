import {
  type RecipeView,
  type RecipeWrite,
  recipeViewSchema,
  recipeWriteSchema,
} from "@forkcast/core/contracts";
import type { FastifyInstance } from "fastify";
import type { z } from "zod";
import { catalogId } from "../../modules/catalog/exposed";
import { bearer } from "./pairing";

/** A recipe that uses every part of the format: groups, ranges, "to taste", optional lines. */
export const sampleRecipe = (
  overrides: Partial<z.input<typeof recipeWriteSchema>> = {},
): RecipeWrite =>
  recipeWriteSchema.parse({
    title: "Tarte aux tomates",
    language: "fr",
    description: "Une tarte d'été.",
    cuisine: "française",
    servings: 4,
    servingsEstimated: false,
    yieldLabel: null,
    times: { prepMin: 20, cookMin: 35, totalMin: 55 },
    timesEstimated: true,
    groups: [
      {
        title: "Pâte",
        lines: [
          {
            rawText: "200 g de farine",
            nameText: "farine",
            note: null,
            quantityMin: 200,
            quantityMax: null,
            unitId: "g",
            qtyOrigin: "source",
            optional: false,
            ingredientId: catalogId("ingredient", "flour"),
            matchStatus: "matched",
            matchConfidence: 0.92,
          },
        ],
      },
      {
        title: null,
        lines: [
          {
            rawText: "3 à 4 tomates",
            nameText: "tomates",
            note: "bien mûres",
            quantityMin: 3,
            quantityMax: 4,
            unitId: null,
            qtyOrigin: "source",
            optional: false,
            ingredientId: catalogId("ingredient", "tomato"),
            matchStatus: "manual",
            matchConfidence: null,
          },
          {
            rawText: "Une poignée de basilic",
            nameText: "basilic",
            note: null,
            quantityMin: 1,
            quantityMax: null,
            unitId: "handful",
            qtyOrigin: "estimated",
            optional: true,
            ingredientId: null,
            matchStatus: "unmatched",
            matchConfidence: null,
          },
          {
            rawText: "Sel",
            nameText: "sel",
            note: null,
            quantityMin: null,
            quantityMax: null,
            unitId: null,
            qtyOrigin: "unspecified",
            optional: false,
            ingredientId: null,
            matchStatus: "ambiguous",
            matchConfidence: 0.4,
          },
        ],
      },
    ],
    steps: [
      { text: "Étaler la pâte.", durationSec: null },
      { text: "Cuire à 200 °C.", durationSec: 2100 },
    ],
    source: { kind: "web", url: "https://example.com/tarte?utm_source=x", author: "Camille" },
    origin: "manual",
    imageAssetId: null,
    ...overrides,
  });

/** The write body a view stands for: what a round trip must give back. */
export const toWrite = (view: RecipeView): RecipeWrite => {
  const {
    id: _id,
    version: _version,
    scope: _scope,
    imageThumbhash: _imageThumbhash,
    rating: _rating,
    isFavorite: _isFavorite,
    toCook: _toCook,
    cookCount: _cookCount,
    lastCookedAt: _lastCookedAt,
    tags: _tags,
    collections: _collections,
    createdAt: _c,
    updatedAt: _u,
    ...rest
  } = view;
  return {
    ...rest,
    groups: rest.groups.map(({ key: _groupKey, title, lines }) => ({
      title,
      lines: lines.map(({ key: _key, ...line }) => line),
    })),
    steps: rest.steps.map(({ key: _stepKey, ...step }) => step),
  };
};

export const createRecipeVia = async (
  app: FastifyInstance,
  token: string,
  recipe: RecipeWrite = sampleRecipe(),
): Promise<RecipeView> => {
  const response = await app.inject({
    method: "POST",
    url: "/v1/recipes",
    headers: bearer(token),
    payload: recipe,
  });
  if (response.statusCode !== 201) {
    throw new Error(`POST /v1/recipes answered ${response.statusCode}: ${response.body}`);
  }
  return recipeViewSchema.parse(response.json());
};
