import { describe, expect, it } from "vitest";
import { integrationDb } from "../../app/integration-support/database";
import { catalogId } from "../../modules/catalog/exposed";

const { prisma } = integrationDb;

const TOMATO = catalogId("ingredient", "tomato");

const personalRecipe = { title: "Soupe", language: "fr", origin: "manual" };

const newRecipeId = async () => (await prisma.recipe.create({ data: personalRecipe })).id;

const line = (recipeId: string, overrides: Record<string, unknown> = {}) => ({
  recipeId,
  position: 0,
  rawText: "2 tomates",
  nameText: "tomates",
  qtyOrigin: "source",
  matchStatus: "unmatched",
  ...overrides,
});

describe("hand-written schema constraints", () => {
  it("device.platform only accepts the contract values", async () => {
    const insert = (platform: string) =>
      prisma.device.create({
        data: { name: "Phone", platform, tokenHash: `hash-${platform}` },
      });

    await expect(insert("android")).resolves.toMatchObject({ platform: "android" });
    await expect(insert("symbian")).rejects.toThrow(/device_platform_check/);
  });

  it("installs pg_trgm and unaccent, and a trigram GIN index on ingredient_alias.name_norm", async () => {
    const extensions = await prisma.$queryRaw<{ extname: string }[]>`
      SELECT extname FROM pg_extension WHERE extname IN ('pg_trgm', 'unaccent') ORDER BY extname`;
    expect(extensions.map((row) => row.extname)).toEqual(["pg_trgm", "unaccent"]);
    const indexes = await prisma.$queryRaw<{ indexdef: string }[]>`
      SELECT indexdef FROM pg_indexes WHERE indexname = 'ingredient_alias_name_norm_trgm'`;
    expect(indexes[0]?.indexdef).toMatch(/USING gin \(name_norm gin_trgm_ops\)/);
  });

  it("recipe enums only accept the contract values", async () => {
    await expect(
      prisma.recipe.create({ data: { ...personalRecipe, origin: "stolen" } }),
    ).rejects.toThrow(/recipe_origin_check/);
    await expect(
      prisma.recipe.create({ data: { ...personalRecipe, scope: "shared" } }),
    ).rejects.toThrow(/recipe_scope_check/);
    await expect(
      prisma.recipe.create({ data: { ...personalRecipe, sourceKind: "fax" } }),
    ).rejects.toThrow(/recipe_source_kind_check/);
  });

  it("a catalog recipe needs source_url, license and attribution; a personal one has no catalog_status", async () => {
    const catalog = { ...personalRecipe, scope: "catalog", catalogStatus: "active" };
    await expect(
      prisma.recipe.create({
        data: { ...catalog, sourceUrl: "https://example.org", license: "CC0" },
      }),
    ).rejects.toThrow(/recipe_catalog_row_check/);
    await expect(
      prisma.recipe.create({
        data: { ...catalog, sourceUrl: "https://example.org", license: "CC0", attribution: "Ex" },
      }),
    ).resolves.toMatchObject({ scope: "catalog" });
    await expect(
      prisma.recipe.create({ data: { ...personalRecipe, catalogStatus: "active" } }),
    ).rejects.toThrow(/recipe_catalog_status_check/);
  });

  it("recipe_ingredient keeps quantity_max >= quantity_min and needs a minimum for a maximum", async () => {
    const recipeId = await newRecipeId();
    await expect(
      prisma.recipeIngredient.create({
        data: line(recipeId, { quantityMin: 3, quantityMax: 2 }),
      }),
    ).rejects.toThrow(/recipe_ingredient_quantity_check/);
    await expect(
      prisma.recipeIngredient.create({ data: line(recipeId, { quantityMax: 2 }) }),
    ).rejects.toThrow(/recipe_ingredient_quantity_check/);
    const created = await prisma.recipeIngredient.create({
      data: line(recipeId, { quantityMin: 2, quantityMax: 2 }),
    });
    expect(created.quantityMax?.toNumber()).toBe(2);
  });

  it("enforces pack_size > 0, pack_unit_id requiring pack_size, and exact numeric(12,4) storage", async () => {
    const recipeId = await newRecipeId();
    await expect(
      prisma.recipeIngredient.create({
        data: line(recipeId, { packSize: 0, packUnitId: "g" }),
      }),
    ).rejects.toThrow(/recipe_ingredient_pack_size_check/);
    await expect(
      prisma.recipeIngredient.create({
        data: line(recipeId, { packSize: null, packUnitId: "g" }),
      }),
    ).rejects.toThrow(/recipe_ingredient_pack_unit_check/);

    const saved = await prisma.recipeIngredient.create({
      data: line(recipeId, {
        quantityMin: 0.125,
        quantityMax: 1.5,
        unitId: "can",
        unitRaw: null,
        packSize: 400,
        packUnitId: "g",
      }),
    });
    expect(saved.quantityMin?.toFixed(4)).toBe("0.1250");
    expect(saved.quantityMax?.toFixed(4)).toBe("1.5000");
    expect(saved.packSize?.toFixed(4)).toBe("400.0000");
  });

  it("enforces same-recipe group ownership via composite FK and cascades recipe deletion", async () => {
    const recipeA = await newRecipeId();
    const recipeB = await newRecipeId();
    const groupB = await prisma.recipeIngredientGroup.create({
      data: { recipeId: recipeB, position: 0, title: "B" },
    });

    await expect(
      prisma.recipeIngredient.create({
        data: line(recipeA, { groupId: groupB.id }),
      }),
    ).rejects.toThrow(/recipe_ingredient_recipe_id_group_id_fkey/);

    const groupA = await prisma.recipeIngredientGroup.create({
      data: { recipeId: recipeA, position: 0, title: "A" },
    });
    await prisma.recipeIngredient.create({
      data: line(recipeA, { groupId: groupA.id }),
    });
    await prisma.recipe.delete({ where: { id: recipeA } });
    expect(await prisma.recipeIngredient.count({ where: { recipeId: recipeA } })).toBe(0);
    expect(await prisma.recipeIngredientGroup.count({ where: { recipeId: recipeA } })).toBe(0);
  });

  it("enforces recipe_revision uniqueness, version >= 1, and kind check", async () => {
    const recipeId = await newRecipeId();
    await expect(
      prisma.recipeRevision.create({
        data: { recipeId, version: 0, kind: "create", snapshot: {} },
      }),
    ).rejects.toThrow(/recipe_revision_version_check/);
    await expect(
      prisma.recipeRevision.create({
        data: { recipeId, version: 1, kind: "magic", snapshot: {} },
      }),
    ).rejects.toThrow(/recipe_revision_kind_check/);

    await prisma.recipeRevision.create({
      data: { recipeId, version: 1, kind: "create", snapshot: { title: "v1" } },
    });
    await expect(
      prisma.recipeRevision.create({
        data: { recipeId, version: 1, kind: "edit", snapshot: { title: "dup" } },
      }),
    ).rejects.toThrow(/Unique constraint|recipe_revision_recipe_id_version_key/);
  });

  it("recipe_ingredient enums and match_confidence only accept the contract values", async () => {
    const recipeId = await newRecipeId();
    await expect(
      prisma.recipeIngredient.create({ data: line(recipeId, { qtyOrigin: "guessed" }) }),
    ).rejects.toThrow(/recipe_ingredient_qty_origin_check/);
    await expect(
      prisma.recipeIngredient.create({ data: line(recipeId, { matchStatus: "maybe" }) }),
    ).rejects.toThrow(/recipe_ingredient_match_status_check/);
    await expect(
      prisma.recipeIngredient.create({ data: line(recipeId, { matchConfidence: 1.5 }) }),
    ).rejects.toThrow(/recipe_ingredient_match_confidence_check/);
  });

  it("unit enums only accept the contract values", async () => {
    await expect(
      prisma.unit.create({ data: { id: "zz_bad", dimension: "time", toBase: 1 } }),
    ).rejects.toThrow(/unit_dimension_check/);
    await expect(
      prisma.unit.create({
        data: { id: "zz_bad", dimension: "mass", toBase: 1, system: "imperial" },
      }),
    ).rejects.toThrow(/unit_system_check/);
    await expect(
      prisma.unitAlias.create({ data: { unitId: "g", lang: "de", text: "Gramm" } }),
    ).rejects.toThrow(/unit_alias_lang_check/);
  });

  it("ingredient keys are slugs and ingredient enums only accept the contract values", async () => {
    await expect(
      prisma.ingredient.create({ data: { key: "Bad Key", origin: "user" } }),
    ).rejects.toThrow(/ingredient_key_check/);
    await expect(
      prisma.ingredient.create({ data: { key: "zz_bad", origin: "market" } }),
    ).rejects.toThrow(/ingredient_origin_check/);
    await expect(
      prisma.ingredient.create({ data: { key: "zz_bad", origin: "user", status: "gone" } }),
    ).rejects.toThrow(/ingredient_status_check/);
    await expect(
      prisma.ingredientCategory.create({ data: { key: "Aisle 1", aisleOrder: 1 } }),
    ).rejects.toThrow(/ingredient_category_key_check/);
  });

  it("ingredient_alias allows one primary name per language and one row per normalized name", async () => {
    const alias = { ingredientId: TOMATO, lang: "fr", kind: "alias", source: "user" };
    await expect(
      prisma.ingredientAlias.create({
        data: { ...alias, name: "pomme d'amour", nameNorm: "pomme d'amour", isPrimary: true },
      }),
    ).rejects.toThrow(/ingredient_alias_one_primary/);
    await expect(
      prisma.ingredientAlias.create({ data: { ...alias, name: "Tomate", nameNorm: "tomate" } }),
    ).rejects.toThrow(/Unique constraint|ingredient_alias_ingredient_id_lang_name_norm_key/);
    await expect(
      prisma.ingredientAlias.create({
        data: { ...alias, name: "x", nameNorm: "x", kind: "slang" },
      }),
    ).rejects.toThrow(/ingredient_alias_kind_check/);
    await expect(
      prisma.ingredientAlias.create({ data: { ...alias, name: "x", nameNorm: "x", lang: "de" } }),
    ).rejects.toThrow(/ingredient_alias_lang_check/);
    await expect(
      prisma.ingredientAlias.create({
        data: { ...alias, name: "x", nameNorm: "x", source: "web" },
      }),
    ).rejects.toThrow(/ingredient_alias_source_check/);
  });

  it("ingredient_conversion checks its source, confidence and weight", async () => {
    const conversion = { ingredientId: TOMATO, unitId: "cup", gramsPerUnit: 180 };
    await expect(
      prisma.ingredientConversion.create({
        data: { ...conversion, source: "guess", confidence: 0.5 },
      }),
    ).rejects.toThrow(/ingredient_conversion_source_check/);
    await expect(
      prisma.ingredientConversion.create({
        data: { ...conversion, source: "user", confidence: 2 },
      }),
    ).rejects.toThrow(/ingredient_conversion_confidence_check/);
    await expect(
      prisma.ingredientConversion.create({
        data: { ...conversion, gramsPerUnit: 0, source: "user", confidence: 0.5 },
      }),
    ).rejects.toThrow(/ingredient_conversion_grams_check/);
  });

  it("enforces tag kind, cook_log rating/servings checks and seeds season tags", async () => {
    const seasons = await prisma.tag.findMany({
      where: { kind: "season" },
      orderBy: { nameNorm: "asc" },
    });
    expect(seasons.map((s) => s.nameNorm)).toEqual(["autumn", "spring", "summer", "winter"]);
    await expect(
      prisma.tag.create({ data: { name: "Bad", nameNorm: "bad", kind: "system" } }),
    ).rejects.toThrow(/tag_kind_check/);

    const recipeId = await newRecipeId();
    await expect(prisma.cookLog.create({ data: { recipeId, rating: 6 } })).rejects.toThrow(
      /cook_log_rating_check/,
    );
    await expect(prisma.cookLog.create({ data: { recipeId, servings: 0 } })).rejects.toThrow(
      /cook_log_servings_check/,
    );
  });

  it("enforces capture, asset and evidence constraints", async () => {
    await expect(
      prisma.asset.create({
        data: {
          sha256: "a".repeat(64),
          mimeType: "audio/mpeg",
          bytes: 0,
          storageKey: "media/aa/a",
        },
      }),
    ).rejects.toThrow(/asset_bytes_check/);

    await expect(
      prisma.capture.create({
        data: {
          id: "01940000-0000-7000-8000-000000000001",
          inputKind: "fax",
          intent: "extract",
          status: "queued",
        },
      }),
    ).rejects.toThrow(/capture_input_kind_check/);

    await expect(
      prisma.capture.create({
        data: {
          id: "01940000-0000-7000-8000-000000000002",
          inputKind: "text",
          intent: "extract",
          status: "done",
        },
      }),
    ).rejects.toThrow(/capture_status_check/);

    const parent = await prisma.capture.create({
      data: {
        id: "01940000-0000-7000-8000-000000000010",
        inputKind: "url",
        intent: "extract",
        status: "needs_input",
      },
    });
    await prisma.capture.create({
      data: {
        id: "01940000-0000-7000-8000-000000000011",
        inputKind: "text",
        intent: "extract",
        status: "queued",
        supersedesId: parent.id,
      },
    });
    await expect(
      prisma.capture.create({
        data: {
          id: "01940000-0000-7000-8000-000000000012",
          inputKind: "text",
          intent: "extract",
          status: "queued",
          supersedesId: parent.id,
        },
      }),
    ).rejects.toThrow(/capture_supersedes_id_unique|Unique constraint/);
  });
});
