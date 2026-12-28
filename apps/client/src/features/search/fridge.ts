import type { FridgeScan, Pantry, PantryNeed } from "@forkcast/core/contracts";
import { hasAllIngredients } from "@forkcast/core/domain";
import { quantity } from "../shopping/display";
import { decimal } from "../shopping/price";

export type Food = Pantry["items"][number];
export type DraftFood = Food & {
  localId: string;
  enabled: boolean;
  source: "photo" | "uncertain" | "manual";
};
export const reviewScan = (scan: FridgeScan): DraftFood[] =>
  scan.items.map(({ confidence, ...food }, i) => ({
    localId: `photo-${i}`,
    ...food,
    enabled: confidence === "clear",
    source: confidence === "clear" ? "photo" : "uncertain",
    priority: false,
  }));
export const toPantry = (
  food: readonly DraftFood[],
  servings: number | null,
  includeOptional: boolean,
): Pantry => ({
  items: food
    .filter((i) => i.enabled)
    .map(({ name, quantity, unit, priority }) => ({ name, quantity, unit, priority })),
  servings,
  includeOptional,
});
export const validAmount = (amount: string) => {
  const n = decimal(amount);
  return !amount.trim() || (n !== null && n <= 100000);
};
export const makeFood = (
  name: string,
  amount: string,
  unit: NonNullable<Food["unit"]>,
  priority: boolean,
  localId: string,
): DraftFood | null => {
  const label = name.trim();
  const n = decimal(amount);
  if (!label || label.length > 100 || !validAmount(amount)) return null;
  return {
    localId,
    name: label,
    quantity: n,
    unit: n === null ? null : unit,
    source: "manual",
    enabled: true,
    priority,
  };
};

export const describeCoverage = (needs: PantryNeed[]) => {
  const available = needs.filter((n) => n.status === "enough");
  const checks = needs.filter((n) => n.status === "check");
  const missing = needs.filter((n) => n.status === "missing" || n.status === "short");
  const complete = hasAllIngredients(needs);
  const count = missing.length;
  const priority = needs.filter((n) => n.priority).map((n) => n.name);
  const heading = complete
    ? "Tout semble disponible"
    : !missing.length
      ? "À vérifier"
      : count === 1
        ? "1 ingrédient à compléter"
        : `${count} ingrédients à compléter`;
  const gaps = missing.map((n) =>
    n.shortfall ? `${n.name} (${quantity(n.shortfall.quantity, n.shortfall.unit)})` : n.name,
  );
  const detail = [
    priority.length ? `À finir · ${priority.join(", ")}` : null,
    gaps.length ? `Manque · ${gaps.join(", ")}` : null,
    checks.length ? `À vérifier · ${checks.map((n) => n.name).join(", ")}` : null,
    complete && !priority.length ? available.map((n) => n.name).join(", ") : null,
  ]
    .filter(Boolean)
    .join("\n");
  return { heading, detail, complete };
};
