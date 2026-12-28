import { type StorePrice, storePriceSchema } from "@forkcast/core/contracts";
import { z } from "zod";
import { publicCatalog } from "./s-kaupat-page";

const storeSchema = z.object({ name: z.string().min(1) });
const currentStoreSchema = z.object({ currentStoreId: z.string().regex(/^\d+$/) });
const productSchema = z.object({
  name: z.string().min(1),
  storeId: z.string(),
  ean: z.string(),
  id: z.string(),
  depositPrice: z.number().nonnegative().nullish(),
  measurement: z.object({ pceApproxWeight: z.number().nullish() }).nullish(),
  pricing: z.object({
    currentPrice: z.number().positive(),
    comparisonPrice: z.number().positive().nullish(),
    comparisonUnit: z.string().nullish(),
    salesUnit: z.literal("PCE"),
    depositPrice: z.number().nonnegative().nullish(),
    isApproximatePrice: z.boolean(),
    quantityMultiplier: z.literal(1),
  }),
});
type Product = z.infer<typeof productSchema>;
type Pack = Pick<StorePrice, "unit" | "size" | "loose" | "gramsPerPiece" | "priceCents">;

const cents = (price: number) => Math.round(price * 100);

const packFor = ({ name, measurement, pricing }: Product, deposit: number): Pack | null => {
  const net = cents(pricing.currentPrice) - deposit;
  const rate = pricing.comparisonPrice;
  const basis = pricing.comparisonUnit;
  const weight = measurement?.pceApproxWeight;
  if (
    weight &&
    weight > 0 &&
    pricing.isApproximatePrice &&
    basis === "KG" &&
    rate &&
    deposit === 0 &&
    Math.abs(rate * weight * 100 - net) <= 1
  ) {
    return {
      priceCents: cents(rate),
      size: 1000,
      unit: "g",
      loose: true,
      gramsPerPiece: Math.round(weight * 1000000) / 1000,
    };
  }

  const fixed = { loose: false, priceCents: net, gramsPerPiece: null };
  const eggCount = /\b(?:kanan\s*)?munat?\b/i.test(name)
    ? /\b(?:s|m|l|xl|ml)(\d{1,2})\b/i.exec(name)?.[1]
    : undefined;
  const count = /\b(\d{1,3})\s*kpl\b/i.exec(name)?.[1] ?? eggCount;
  const measures = [
    ...name
      .toLowerCase()
      .matchAll(
        /(?:^|[\s(])(?:(\d{1,3})\s*[x×]\s*)?(\d+(?:[,.]\d+)?)\s*(kg|g|ml|cl|dl|l)(?:\s*[x×]\s*(\d{1,3}))?\b/g,
      ),
  ];
  const eggs = /\b(?:kanan\s*)?munat?\b/i.test(name);
  if (count && eggCount && count !== eggCount) return null;
  if (count && basis === "PCE" && rate) {
    if (Math.abs(rate * Number(count) * 100 - net) > 0.51 + Number(count) / 2) return null;
    return { ...fixed, unit: "piece", size: Number(count) };
  }
  if (measures.length === 0 && basis === "PCE" && rate && Math.abs(cents(rate) - net) <= 1) {
    return { ...fixed, unit: "piece", size: 1 };
  }
  const match = measures[0];
  if (!rate || measures.length !== 1 || !match?.[2] || !match[3]) return null;
  const scale: Record<string, number> = { kg: 1000, g: 1, l: 1000, dl: 100, cl: 10, ml: 1 };
  if (match[1] && match[4]) return null;
  const size =
    Number(match[1] ?? match[4] ?? 1) * Number(match[2].replace(",", ".")) * (scale[match[3]] ?? 0);
  const unit = match[3].endsWith("g") ? "g" : "ml";
  if (basis !== (unit === "g" ? "KG" : "LTR")) return null;
  // Both the comparison price and the price per pack are rounded to cents.
  if (Math.abs((rate * size) / 10 - net) > 0.51 + size / 2000) return null;
  if (count && unit === "g" && Number(count) > 0) {
    const gramsPerPiece = size / Number(count);
    if (eggs) return { ...fixed, unit: "piece", size: Number(count), gramsPerPiece };
    return { ...fixed, unit, size, gramsPerPiece };
  }
  return { ...fixed, unit, size };
};

export const parseSKaupatProduct = (
  html: string,
  productId: string,
  observedAt: string,
): StorePrice | null => {
  const state = publicCatalog(html);
  if (!state) return null;
  const current = currentStoreSchema.safeParse(state.ROOT_QUERY);
  if (!current.success) return null;
  const storeId = current.data.currentStoreId;
  const store = storeSchema.safeParse(state[`Store:${JSON.stringify({ id: storeId })}`]);
  const product = productSchema.safeParse(
    state[`Product:${JSON.stringify({ id: productId, storeId })}`],
  );
  if (!store.success || !product.success) return null;
  const row = product.data;
  if (row.id !== productId || row.ean !== productId || row.storeId !== storeId) return null;
  const depositCents = cents(row.depositPrice ?? row.pricing.depositPrice ?? 0);
  const pack = packFor(row, depositCents);
  if (pack === null) return null;
  const price = storePriceSchema.safeParse({
    ...pack,
    productId,
    depositCents,
    observedAt,
    storeId,
    storeName: store.data.name,
    name: row.name,
    approximate: row.pricing.isApproximatePrice,
    source: "s-kaupat",
    currency: "EUR",
  });
  return price.success ? price.data : null;
};
