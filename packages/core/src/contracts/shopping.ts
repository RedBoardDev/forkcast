import { z } from "zod";
import { unitSchema } from "./catalog";
import { matchStatusSchema } from "./recipe";
import { defineRoute } from "./route";

export const SHOPPING_UNITS = { GRAM: "g", MILLILITRE: "ml", PIECE: "piece" } as const;

const PRICE_SOURCES = { SKAUPAT: "s-kaupat", MANUAL: "manual" } as const;

export const STORE_CHAINS = {
  S_MARKET: "s-market",
  PRISMA: "prisma",
  ALEPA: "alepa",
  SALE: "sale",
  HERKKU: "herkku",
  SOKOS_HERKKU: "sokos-herkku",
  MESTARIN_HERKKU: "mestarin-herkku",
} as const;
export type StoreChain = (typeof STORE_CHAINS)[keyof typeof STORE_CHAINS];
export const sKaupatId = z.string().regex(/^\d{9}$/);
const slug = z
  .string()
  .max(180)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const place = z.object({
  name: z.string().trim().min(1).max(160),
  address: z.string().trim().max(300),
});
export const coordinatesSchema = z.object({
  latitude: z.number().min(-85).max(85),
  longitude: z.number().min(-180).max(180),
});
export const sKaupatStoreSchema = place.extend({
  provider: z.literal(PRICE_SOURCES.SKAUPAT),
  id: sKaupatId,
  slug,
  chain: z.string().min(1).max(60),
  coordinates: coordinatesSchema.nullable(),
});
export type SKaupatStore = z.infer<typeof sKaupatStoreSchema>;
const shoppingStoreSchema = z.discriminatedUnion("provider", [
  sKaupatStoreSchema,
  place.extend({ provider: z.literal(PRICE_SOURCES.MANUAL), id: z.string().min(1).max(600) }),
]);
export type ShoppingStore = z.infer<typeof shoppingStoreSchema>;

export const findStores = defineRoute({
  method: "POST",
  path: "/v1/stores/s-kaupat/locations",
  auth: "any",
  body: z
    .object({ query: z.string().trim().max(80), chain: z.enum(STORE_CHAINS).optional() })
    .refine(({ query, chain }) => query.length >= 2 || (query.length === 0 && chain !== undefined)),
  response: z.object({ items: z.array(sKaupatStoreSchema).max(24), total: z.int().nonnegative() }),
});

export const locateStore = defineRoute({
  method: "POST",
  path: "/v1/stores/s-kaupat/location",
  auth: "any",
  body: z.object({ storeId: sKaupatId, slug }),
  response: z.object({ item: sKaupatStoreSchema }),
});

export const storePriceSchema = z.object({
  productId: z.string().min(1),
  name: z.string().min(1).max(400),
  priceCents: z.int().positive(),
  depositCents: z.int().nonnegative(),
  currency: z.literal("EUR"),
  size: z.number().positive(),
  unit: z.enum(SHOPPING_UNITS),
  loose: z.boolean(),
  approximate: z.boolean(),
  perUnit: z.object({ unitId: z.string().min(1), amount: z.number().positive() }).optional(),
  gramsPerPiece: z.number().positive().nullable(),
  observedAt: z.iso.datetime(),
  storeName: z.string().min(1),
  storeId: z.string().min(1),
  source: z.enum(PRICE_SOURCES),
});
export type StorePrice = z.infer<typeof storePriceSchema>;

export const searchStoreProducts = defineRoute({
  method: "POST",
  path: "/v1/stores/s-kaupat/search",
  auth: "any",
  body: z.object({
    query: z.string().trim().min(2).max(400),
    storeId: sKaupatId.optional(),
    refresh: z.literal(true).optional(),
  }),
  response: z.object({ items: z.array(storePriceSchema).max(6), partial: z.boolean() }),
});

export const MAX_PRODUCT_NAME_SEARCHES = 20;

export const suggestStoreProducts = defineRoute({
  method: "POST",
  path: "/v1/stores/s-kaupat/suggestions",
  auth: "any",
  body: z.object({
    ingredientIds: z.array(z.uuid()).min(1).max(100),
    finnishNames: z
      .record(z.uuid(), z.string().trim().min(2).max(100))
      .refine((names) => Object.keys(names).length <= 100)
      .optional(),
    storeId: sKaupatId.optional(),
  }),
  response: z.object({
    items: z.array(
      z.object({
        ingredientId: z.uuid(),
        price: storePriceSchema,
        needsConfirmation: z.literal(true).optional(),
      }),
    ),
    partial: z.boolean(),
  }),
});

const shoppingIngredientSchema = z.object({
  id: z.uuid(),
  label: z.string().min(1),
  finnishName: z.string().nullable(),
  categoryKey: z.string().nullable(),
  aisleOrder: z.int().nonnegative().nullable(),
  conversions: z.array(z.object({ unitId: z.string(), gramsPerUnit: z.number().positive() })),
});
export type ShoppingIngredient = z.infer<typeof shoppingIngredientSchema>;

export const lookupShoppingIngredients = defineRoute({
  method: "POST",
  path: "/v1/ingredients/shopping",
  auth: "any",
  body: z.object({
    language: z.string().min(1).max(32).optional(),
    lines: z
      .array(
        z.object({
          ingredientId: z.uuid().nullable(),
          name: z.string().max(500),
          matchStatus: matchStatusSchema.optional(),
        }),
      )
      .min(1)
      .max(200),
  }),
  response: z.object({ items: z.array(shoppingIngredientSchema.nullable()) }),
});

const snapshotLineSchema = z.object({
  id: z.string().min(1),
  ingredientId: z.uuid().nullable(),
  name: z.string().min(1),
  unitId: z.string().nullable(),
  unitRaw: z.string().nullable(),
  quantityMin: z.number().positive().nullable(),
  quantityMax: z.number().positive().nullable(),
  packSize: z.number().positive().nullable(),
  packUnitId: z.string().nullable(),
  estimated: z.boolean(),
  optional: z.boolean(),
  ingredient: shoppingIngredientSchema.nullable(),
});

const shoppingSourceSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  servings: z.int().positive().nullable(),
  lines: z.array(snapshotLineSchema),
});
export type ShoppingSource = z.infer<typeof shoppingSourceSchema>;

const pricesSchema = z.record(z.string(), storePriceSchema);
export const shoppingSnapshotSchema = z.object({
  sources: z.array(shoppingSourceSchema),
  units: z.array(unitSchema),
  prices: pricesSchema,
  checked: z.array(z.string()),
  atHome: z.array(z.string()),
  adjustments: z
    .record(z.string(), z.object({ quantity: z.number().positive(), unit: z.enum(SHOPPING_UNITS) }))
    .optional(),
});
export type ShoppingSnapshot = z.infer<typeof shoppingSnapshotSchema>;

export const shoppingProfileSchema = shoppingSnapshotSchema.extend({
  store: shoppingStoreSchema.nullable().default(null),
  recentStores: z.array(shoppingStoreSchema).default([]),
  otherPrices: z.record(z.string(), pricesSchema).default({}),
});
export type ShoppingProfile = z.infer<typeof shoppingProfileSchema>;
