-- Recipe yield label & step section title
ALTER TABLE "recipe" ADD COLUMN "yield_label" TEXT;
ALTER TABLE "recipe_step" ADD COLUMN "section_title" TEXT;

-- Stable logical keys on groups, ingredient lines, and steps (backfilled from id, default uuidv7() for forward compatibility)
ALTER TABLE "recipe_ingredient_group" ADD COLUMN "logical_key" UUID;
UPDATE "recipe_ingredient_group" SET "logical_key" = "id" WHERE "logical_key" IS NULL;
ALTER TABLE "recipe_ingredient_group"
    ALTER COLUMN "logical_key" SET NOT NULL,
    ALTER COLUMN "logical_key" SET DEFAULT uuidv7();
CREATE UNIQUE INDEX "recipe_ingredient_group_recipe_id_logical_key_key"
    ON "recipe_ingredient_group"("recipe_id", "logical_key");

ALTER TABLE "recipe_ingredient" ADD COLUMN "logical_key" UUID;
UPDATE "recipe_ingredient" SET "logical_key" = "id" WHERE "logical_key" IS NULL;
ALTER TABLE "recipe_ingredient"
    ALTER COLUMN "logical_key" SET NOT NULL,
    ALTER COLUMN "logical_key" SET DEFAULT uuidv7();
CREATE UNIQUE INDEX "recipe_ingredient_recipe_id_logical_key_key"
    ON "recipe_ingredient"("recipe_id", "logical_key");

ALTER TABLE "recipe_step" ADD COLUMN "logical_key" UUID;
UPDATE "recipe_step" SET "logical_key" = "id" WHERE "logical_key" IS NULL;
ALTER TABLE "recipe_step"
    ALTER COLUMN "logical_key" SET NOT NULL,
    ALTER COLUMN "logical_key" SET DEFAULT uuidv7();
CREATE UNIQUE INDEX "recipe_step_recipe_id_logical_key_key"
    ON "recipe_step"("recipe_id", "logical_key");

-- Enforce same-recipe group ownership via composite FK
CREATE UNIQUE INDEX "recipe_ingredient_group_recipe_id_id_key"
    ON "recipe_ingredient_group"("recipe_id", "id");
ALTER TABLE "recipe_ingredient" DROP CONSTRAINT "recipe_ingredient_group_id_fkey";
ALTER TABLE "recipe_ingredient"
    ADD CONSTRAINT "recipe_ingredient_recipe_id_group_id_fkey"
    FOREIGN KEY ("recipe_id", "group_id")
    REFERENCES "recipe_ingredient_group"("recipe_id", "id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- Exact decimal quantities, raw unknown units, and pack sizing on recipe_ingredient
ALTER TABLE "recipe_ingredient"
    ALTER COLUMN "quantity_min" TYPE NUMERIC(12, 4) USING "quantity_min"::NUMERIC(12, 4),
    ALTER COLUMN "quantity_max" TYPE NUMERIC(12, 4) USING "quantity_max"::NUMERIC(12, 4),
    ADD COLUMN "unit_raw" TEXT,
    ADD COLUMN "pack_size" NUMERIC(12, 4),
    ADD COLUMN "pack_unit_id" TEXT;

ALTER TABLE "recipe_ingredient"
    ADD CONSTRAINT "recipe_ingredient_pack_unit_id_fkey"
    FOREIGN KEY ("pack_unit_id") REFERENCES "unit"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "recipe_ingredient"
    ADD CONSTRAINT "recipe_ingredient_pack_size_check"
    CHECK ("pack_size" IS NULL OR "pack_size" > 0);

ALTER TABLE "recipe_ingredient"
    ADD CONSTRAINT "recipe_ingredient_pack_unit_check"
    CHECK ("pack_unit_id" IS NULL OR "pack_size" IS NOT NULL);

-- Lightweight recipe revision history
CREATE TABLE "recipe_revision" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "recipe_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recipe_revision_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "recipe_revision_recipe_id_fkey"
        FOREIGN KEY ("recipe_id") REFERENCES "recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "recipe_revision_version_check" CHECK ("version" >= 1),
    CONSTRAINT "recipe_revision_kind_check"
        CHECK ("kind" IN ('create', 'edit', 'capture', 'reimport', 'adopt'))
);

CREATE UNIQUE INDEX "recipe_revision_recipe_id_version_key"
    ON "recipe_revision"("recipe_id", "version");

-- Backfill baseline revisions for any existing non-deleted recipes
INSERT INTO "recipe_revision" ("recipe_id", "version", "kind", "snapshot", "created_at")
SELECT
    r."id",
    r."version",
    CASE WHEN r."version" = 1 THEN 'create' ELSE 'edit' END,
    jsonb_build_object(
        'title', r."title",
        'language', r."language",
        'description', r."description",
        'cuisine', r."cuisine",
        'servings', r."servings",
        'servingsEstimated', r."servings_estimated",
        'yieldLabel', r."yield_label",
        'times', jsonb_build_object(
            'prepMin', r."prep_min",
            'cookMin', r."cook_min",
            'totalMin', r."total_min"
        ),
        'timesEstimated', r."times_estimated",
        'groups', COALESCE((
            SELECT jsonb_agg(
                jsonb_build_object(
                    'key', g."logical_key",
                    'title', g."title",
                    'lines', COALESCE((
                        SELECT jsonb_agg(
                            jsonb_build_object(
                                'key', l."logical_key",
                                'rawText', l."raw_text",
                                'nameText', l."name_text",
                                'note', l."note",
                                'quantityMin', l."quantity_min",
                                'quantityMax', l."quantity_max",
                                'unitId', l."unit_id",
                                'unitRaw', l."unit_raw",
                                'packSize', l."pack_size",
                                'packUnitId', l."pack_unit_id",
                                'qtyOrigin', l."qty_origin",
                                'optional', l."optional",
                                'ingredientId', l."ingredient_id",
                                'matchStatus', l."match_status",
                                'matchConfidence', l."match_confidence"
                            ) ORDER BY l."position"
                        )
                        FROM "recipe_ingredient" l
                        WHERE l."group_id" = g."id"
                    ), '[]'::jsonb)
                ) ORDER BY g."position"
            )
            FROM "recipe_ingredient_group" g
            WHERE g."recipe_id" = r."id"
        ), '[]'::jsonb),
        'steps', COALESCE((
            SELECT jsonb_agg(
                jsonb_build_object(
                    'key', s."logical_key",
                    'sectionTitle', s."section_title",
                    'text', s."text",
                    'durationSec', s."duration_s"
                ) ORDER BY s."position"
            )
            FROM "recipe_step" s
            WHERE s."recipe_id" = r."id"
        ), '[]'::jsonb),
        'source', jsonb_build_object(
            'kind', r."source_kind",
            'url', r."source_url",
            'author', r."source_author"
        ),
        'origin', r."origin",
        'imageAssetId', r."image_asset_id"
    ),
    r."updated_at"
FROM "recipe" r
WHERE r."deleted_at" IS NULL
ON CONFLICT ("recipe_id", "version") DO NOTHING;
