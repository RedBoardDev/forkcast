import { describe, expect, it, vi } from "vitest";
import { fakeDb } from "../../../../../app/test-support";
import { catalogId } from "../../domain/catalog-id";
import { findShoppingIngredients } from "./db-access";
import { shoppingIngredientsHandler } from "./handler";

vi.mock("./db-access", () => ({ findShoppingIngredients: vi.fn(async () => []) }));

describe("metadata for a recipe while the database seed is pending", () => {
  it("selects only the requested identities, keeps order and excludes uncertain text", async () => {
    const db = fakeDb();
    const handler = shoppingIngredientsHandler({ db });
    const sugar = catalogId("ingredient", "vanilla_sugar");
    const milk = catalogId("ingredient", "milk");
    const lines = [
      { ingredientId: sugar, name: "" },
      { ingredientId: null, name: "maitoa" },
      { ingredientId: null, name: "crème fraîche" },
      { ingredientId: null, name: "" },
    ];
    const request = { body: { lines, language: "fr-FR" } };
    const result = await handler(request as Parameters<typeof handler>[0]);
    expect(result.items).toMatchObject([
      {
        id: sugar,
        finnishName: "vaniljasokeri",
        conversions: [{ unitId: "packet", gramsPerUnit: 7.5 }],
      },
      { id: milk, label: "lait" },
      null,
      null,
    ]);
    expect(findShoppingIngredients).toHaveBeenCalledWith(
      db,
      expect.arrayContaining([sugar, milk]),
      ["maitoa", "creme fraiche"],
    );
    expect(vi.mocked(findShoppingIngredients).mock.calls[0]?.[1]).toHaveLength(4);
  });
});
