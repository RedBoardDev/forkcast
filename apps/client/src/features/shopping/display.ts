import type { StorePrice, Unit } from "@forkcast/core/contracts";
import { formatQuantity, purchaseIncrement } from "@forkcast/core/domain";
import { unitDisplayLabel } from "../recipe/display";

const aisles: Record<string, string> = {
  produce: "Fruits et légumes",
  herbs: "Herbes fraîches",
  bakery: "Boulangerie",
  meat: "Viandes",
  fish: "Poissonnerie",
  dairy: "Produits laitiers",
  eggs: "Œufs",
  dry_goods: "Épicerie sèche",
  baking: "Pâtisserie",
  spices: "Épices",
  oils_condiments: "Huiles et sauces",
  canned: "Conserves",
  frozen: "Surgelés",
  drinks: "Boissons",
};
export const aisle = (key?: string | null) => aisles[key ?? ""] ?? "Autres";
export const money = (cents: number) =>
  `${(Math.round(cents) / 100).toFixed(2).replace(".", ",")} €`;
export const quantity = (
  amount: number | null,
  unit: string | null,
  units: readonly Unit[] = [],
) => {
  if (amount === null) return "Quantité à préciser";
  if (amount >= 1000 && (unit === "ml" || unit === "g")) {
    const scaled = Number((amount / 1000).toFixed(3));
    return `${String(scaled).replace(".", ",")} ${unit === "g" ? "kg" : "L"}`;
  }
  const label =
    unit === "piece"
      ? amount > 1
        ? "pièces"
        : "pièce"
      : (unitDisplayLabel(
          units.find((u) => u.id === unit),
          "fr",
        ) ?? unit);
  const metric = unit === "g" || unit === "ml";
  const displayed = metric
    ? String(Number(amount.toFixed(amount >= 10 ? 1 : 3)) || amount)
    : formatQuantity(amount);
  return [displayed.replace(".", ","), label].filter(Boolean).join(" ");
};
export const packLabel = (price: StorePrice) => {
  const cost = money(price.priceCents + price.depositCents);
  const size =
    price.size === 1000 && price.unit !== "piece"
      ? price.unit === "g"
        ? "kg"
        : "L"
      : quantity(price.size, price.unit);
  const increment = purchaseIncrement(price);
  const piece =
    price.loose && increment !== null ? ` · ≈ ${quantity(increment, price.unit)} / pièce` : "";
  const basis = price.loose ? ` / ${size}` : ` · ${quantity(price.size, price.unit)}`;
  return `${price.approximate ? "≈ " : ""}${cost}${basis}${piece}`;
};
export const origin = (price: StorePrice) =>
  `${price.storeName} · ${new Date(price.observedAt).toLocaleDateString("fr-FR")}`;
export const stale = (price: StorePrice) =>
  price.source === "s-kaupat" && Date.now() - Date.parse(price.observedAt) > 86400000;
