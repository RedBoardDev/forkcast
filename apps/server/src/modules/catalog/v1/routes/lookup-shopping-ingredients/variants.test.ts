import { lookupShoppingIngredients } from "@forkcast/core/contracts";
import { expect, it, vi } from "vitest";
import { fakeDb } from "../../../../../app/test-support";
import { catalogId } from "../../domain/catalog-id";
import { findShoppingIngredients } from "./db-access";
import { shoppingIngredientsHandler } from "./handler";

vi.mock("./db-access", () => ({ findShoppingIngredients: vi.fn(async () => []) }));
const milk = catalogId("ingredient", "milk");
const whole = catalogId("ingredient", "whole_milk");
const handler = shoppingIngredientsHandler({ db: fakeDb() });
const read = async () => {
  const body = lookupShoppingIngredients.body.parse({
    language: "fr",
    lines: [
      { name: "Lait entier", ingredientId: milk, matchStatus: "matched" },
      { name: "Lait entier", ingredientId: milk, matchStatus: "manual" },
      { name: "Lait entier", ingredientId: milk },
      { name: "Lait entier", ingredientId: null, matchStatus: "manual" },
      { name: "Beurre doux", ingredientId: milk, matchStatus: "matched" },
    ],
  });
  const result = await handler({ body } as Parameters<typeof handler>[0]);
  return result.items.map((x) => x?.id ?? null);
};
it("updates just the automatic parent when the exact variant is known", async () => {
  expect(await read()).toEqual([whole, milk, milk, null, milk]);
});
it("respects a locked parent or withdrawn variant", async () => {
  const row = {
    key: "milk",
    id: milk,
    parentId: null,
    status: "active",
    category: null,
    locked: true,
    aliases: [],
    conversions: [],
  };
  vi.mocked(findShoppingIngredients).mockResolvedValueOnce([row]);
  expect((await read())[0]).toBe(milk);
  vi.mocked(findShoppingIngredients).mockResolvedValueOnce([
    { ...row, id: whole, key: "whole_milk", parentId: milk, locked: false, status: "deprecated" },
  ]);
  expect((await read())[0]).toBe(milk);
});
