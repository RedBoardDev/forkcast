import { describe, expect, it } from "vitest";
import { integrationConfig } from "../../../../../app/integration-support/config";
import { integrationDb } from "../../../../../app/integration-support/database";
import { seedDevRecipes } from "./command";
import { readDevRecipes } from "./dev-recipe-file";

describe("dev recipe seed", () => {
  it("loads every dev recipe once, linked to the catalog", async () => {
    const { databaseUrl } = integrationConfig();
    const count = readDevRecipes().length;

    expect(await seedDevRecipes(integrationDb, databaseUrl)).toEqual({
      inserted: count,
      skipped: 0,
    });
    expect(await seedDevRecipes(integrationDb, databaseUrl)).toEqual({
      inserted: 0,
      skipped: count,
    });
    expect(await integrationDb.prisma.recipe.count()).toBe(count);
    expect(
      await integrationDb.prisma.recipeIngredient.count({ where: { ingredientId: { not: null } } }),
    ).toBeGreaterThan(count);
  });
});
