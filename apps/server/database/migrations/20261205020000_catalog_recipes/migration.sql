-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "pg_trgm";
CREATE EXTENSION IF NOT EXISTS "unaccent";

-- CreateTable
CREATE TABLE "unit" (
    "id" TEXT NOT NULL,
    "dimension" TEXT NOT NULL,
    "to_base" DOUBLE PRECISION NOT NULL,
    "system" TEXT,

    CONSTRAINT "unit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "unit_alias" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "unit_id" TEXT NOT NULL,
    "lang" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "is_display" BOOLEAN NOT NULL DEFAULT false,
    "is_abbrev" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "unit_alias_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ingredient_category" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "key" TEXT NOT NULL,
    "aisle_order" INTEGER NOT NULL,

    CONSTRAINT "ingredient_category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ingredient" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "key" TEXT NOT NULL,
    "parent_id" UUID,
    "category_id" UUID,
    "origin" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "merged_into_id" UUID,
    "default_unit_id" TEXT,
    "locked" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ingredient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ingredient_alias" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "ingredient_id" UUID NOT NULL,
    "lang" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "name_norm" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT NOT NULL,

    CONSTRAINT "ingredient_alias_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ingredient_conversion" (
    "ingredient_id" UUID NOT NULL,
    "unit_id" TEXT NOT NULL,
    "grams_per_unit" DOUBLE PRECISION NOT NULL,
    "source" TEXT NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "ingredient_conversion_pkey" PRIMARY KEY ("ingredient_id","unit_id")
);

-- CreateTable
CREATE TABLE "recipe" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "scope" TEXT NOT NULL DEFAULT 'personal',
    "catalog_status" TEXT,
    "title" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "description" TEXT,
    "servings" INTEGER,
    "servings_estimated" BOOLEAN NOT NULL DEFAULT false,
    "prep_min" INTEGER,
    "cook_min" INTEGER,
    "total_min" INTEGER,
    "times_estimated" BOOLEAN NOT NULL DEFAULT false,
    "cuisine" TEXT,
    "rating" INTEGER,
    "source_kind" TEXT,
    "source_url" TEXT,
    "source_url_norm" TEXT,
    "source_author" TEXT,
    "captured_at" TIMESTAMPTZ(3),
    "capture_id" UUID,
    "image_asset_id" UUID,
    "origin" TEXT NOT NULL,
    "source_recipe_id" UUID,
    "source_version" INTEGER,
    "license" TEXT,
    "attribution" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "recipe_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recipe_ingredient_group" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "recipe_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "title" TEXT,

    CONSTRAINT "recipe_ingredient_group_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recipe_ingredient" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "recipe_id" UUID NOT NULL,
    "group_id" UUID,
    "position" INTEGER NOT NULL,
    "raw_text" TEXT NOT NULL,
    "name_text" TEXT NOT NULL,
    "note" TEXT,
    "quantity_min" DOUBLE PRECISION,
    "quantity_max" DOUBLE PRECISION,
    "unit_id" TEXT,
    "qty_origin" TEXT NOT NULL,
    "ingredient_id" UUID,
    "optional" BOOLEAN NOT NULL DEFAULT false,
    "match_status" TEXT NOT NULL,
    "match_confidence" DOUBLE PRECISION,

    CONSTRAINT "recipe_ingredient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recipe_step" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "recipe_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "duration_s" INTEGER,

    CONSTRAINT "recipe_step_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "unit_alias_unit_id_lang_text_key" ON "unit_alias"("unit_id", "lang", "text");

-- CreateIndex
CREATE UNIQUE INDEX "ingredient_category_key_key" ON "ingredient_category"("key");

-- CreateIndex
CREATE UNIQUE INDEX "ingredient_key_key" ON "ingredient"("key");

-- CreateIndex
CREATE INDEX "ingredient_parent_id_idx" ON "ingredient"("parent_id");

-- CreateIndex
CREATE INDEX "ingredient_category_id_idx" ON "ingredient"("category_id");

-- CreateIndex
CREATE UNIQUE INDEX "ingredient_alias_ingredient_id_lang_name_norm_key" ON "ingredient_alias"("ingredient_id", "lang", "name_norm");

-- CreateIndex
CREATE INDEX "ingredient_conversion_unit_id_idx" ON "ingredient_conversion"("unit_id");

-- CreateIndex
CREATE INDEX "recipe_updated_at_id_idx" ON "recipe"("updated_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "recipe_title_id_idx" ON "recipe"("title", "id");

-- CreateIndex
CREATE INDEX "recipe_source_url_norm_idx" ON "recipe"("source_url_norm");

-- CreateIndex
CREATE UNIQUE INDEX "recipe_ingredient_group_recipe_id_position_key" ON "recipe_ingredient_group"("recipe_id", "position");

-- CreateIndex
CREATE INDEX "recipe_ingredient_group_id_idx" ON "recipe_ingredient"("group_id");

-- CreateIndex
CREATE INDEX "recipe_ingredient_ingredient_id_idx" ON "recipe_ingredient"("ingredient_id");

-- CreateIndex
CREATE UNIQUE INDEX "recipe_ingredient_recipe_id_position_key" ON "recipe_ingredient"("recipe_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "recipe_step_recipe_id_position_key" ON "recipe_step"("recipe_id", "position");

-- AddForeignKey
ALTER TABLE "unit_alias" ADD CONSTRAINT "unit_alias_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "unit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ingredient" ADD CONSTRAINT "ingredient_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "ingredient"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ingredient" ADD CONSTRAINT "ingredient_merged_into_id_fkey" FOREIGN KEY ("merged_into_id") REFERENCES "ingredient"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ingredient" ADD CONSTRAINT "ingredient_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "ingredient_category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ingredient" ADD CONSTRAINT "ingredient_default_unit_id_fkey" FOREIGN KEY ("default_unit_id") REFERENCES "unit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ingredient_alias" ADD CONSTRAINT "ingredient_alias_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "ingredient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ingredient_conversion" ADD CONSTRAINT "ingredient_conversion_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "ingredient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ingredient_conversion" ADD CONSTRAINT "ingredient_conversion_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "unit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe" ADD CONSTRAINT "recipe_source_recipe_id_fkey" FOREIGN KEY ("source_recipe_id") REFERENCES "recipe"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_ingredient_group" ADD CONSTRAINT "recipe_ingredient_group_recipe_id_fkey" FOREIGN KEY ("recipe_id") REFERENCES "recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_ingredient" ADD CONSTRAINT "recipe_ingredient_recipe_id_fkey" FOREIGN KEY ("recipe_id") REFERENCES "recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_ingredient" ADD CONSTRAINT "recipe_ingredient_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "recipe_ingredient_group"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_ingredient" ADD CONSTRAINT "recipe_ingredient_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "unit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_ingredient" ADD CONSTRAINT "recipe_ingredient_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "ingredient"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_step" ADD CONSTRAINT "recipe_step_recipe_id_fkey" FOREIGN KEY ("recipe_id") REFERENCES "recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-written: enums are text + CHECK, mirrored by the `as const` maps in contracts.
ALTER TABLE "unit" ADD CONSTRAINT "unit_dimension_check"
    CHECK ("dimension" IN ('mass', 'volume', 'count', 'other'));
ALTER TABLE "unit" ADD CONSTRAINT "unit_system_check"
    CHECK ("system" IS NULL OR "system" IN ('metric', 'us', 'fi'));
ALTER TABLE "unit" ADD CONSTRAINT "unit_to_base_check" CHECK ("to_base" > 0);
ALTER TABLE "unit_alias" ADD CONSTRAINT "unit_alias_lang_check"
    CHECK ("lang" IN ('fr', 'en', 'fi', 'und'));

ALTER TABLE "ingredient_category" ADD CONSTRAINT "ingredient_category_key_check"
    CHECK ("key" ~ '^[a-z0-9]+(_[a-z0-9]+)*$');
ALTER TABLE "ingredient" ADD CONSTRAINT "ingredient_key_check"
    CHECK ("key" ~ '^[a-z0-9]+(_[a-z0-9]+)*$');
ALTER TABLE "ingredient" ADD CONSTRAINT "ingredient_origin_check"
    CHECK ("origin" IN ('seed', 'user', 'ai'));
ALTER TABLE "ingredient" ADD CONSTRAINT "ingredient_status_check"
    CHECK ("status" IN ('active', 'provisional', 'deprecated'));

ALTER TABLE "ingredient_alias" ADD CONSTRAINT "ingredient_alias_lang_check"
    CHECK ("lang" IN ('fr', 'en', 'fi', 'und'));
ALTER TABLE "ingredient_alias" ADD CONSTRAINT "ingredient_alias_kind_check"
    CHECK ("kind" IN ('label', 'alias', 'plural', 'misspelling'));
ALTER TABLE "ingredient_alias" ADD CONSTRAINT "ingredient_alias_source_check"
    CHECK ("source" IN ('seed', 'user', 'ai'));

-- Hand-written: one primary name per (ingredient, lang), and trigram search on names.
CREATE UNIQUE INDEX "ingredient_alias_one_primary" ON "ingredient_alias"("ingredient_id", "lang")
    WHERE "is_primary";
CREATE INDEX "ingredient_alias_name_norm_trgm" ON "ingredient_alias"
    USING GIN ("name_norm" gin_trgm_ops);

ALTER TABLE "ingredient_conversion" ADD CONSTRAINT "ingredient_conversion_source_check"
    CHECK ("source" IN ('draft', 'usda', 'user'));
ALTER TABLE "ingredient_conversion" ADD CONSTRAINT "ingredient_conversion_confidence_check"
    CHECK ("confidence" >= 0 AND "confidence" <= 1);
ALTER TABLE "ingredient_conversion" ADD CONSTRAINT "ingredient_conversion_grams_check"
    CHECK ("grams_per_unit" > 0);

ALTER TABLE "recipe" ADD CONSTRAINT "recipe_scope_check"
    CHECK ("scope" IN ('personal', 'catalog'));
ALTER TABLE "recipe" ADD CONSTRAINT "recipe_catalog_status_check"
    CHECK (("scope" = 'catalog' AND "catalog_status" IN ('active', 'retired'))
        OR ("scope" <> 'catalog' AND "catalog_status" IS NULL));
ALTER TABLE "recipe" ADD CONSTRAINT "recipe_catalog_row_check"
    CHECK ("scope" <> 'catalog'
        OR ("source_url" IS NOT NULL AND "license" IS NOT NULL AND "attribution" IS NOT NULL));
ALTER TABLE "recipe" ADD CONSTRAINT "recipe_origin_check"
    CHECK ("origin" IN ('captured', 'manual', 'ai_generated', 'adopted'));
ALTER TABLE "recipe" ADD CONSTRAINT "recipe_source_kind_check"
    CHECK ("source_kind" IS NULL OR "source_kind" IN ('web', 'social', 'book', 'person', 'other'));
ALTER TABLE "recipe" ADD CONSTRAINT "recipe_rating_check"
    CHECK ("rating" IS NULL OR "rating" BETWEEN 1 AND 5);
ALTER TABLE "recipe" ADD CONSTRAINT "recipe_version_check" CHECK ("version" >= 1);

ALTER TABLE "recipe_ingredient" ADD CONSTRAINT "recipe_ingredient_qty_origin_check"
    CHECK ("qty_origin" IN ('source', 'estimated', 'unspecified'));
ALTER TABLE "recipe_ingredient" ADD CONSTRAINT "recipe_ingredient_match_status_check"
    CHECK ("match_status" IN ('matched', 'ambiguous', 'unmatched', 'manual'));
ALTER TABLE "recipe_ingredient" ADD CONSTRAINT "recipe_ingredient_match_confidence_check"
    CHECK ("match_confidence" IS NULL OR ("match_confidence" >= 0 AND "match_confidence" <= 1));
ALTER TABLE "recipe_ingredient" ADD CONSTRAINT "recipe_ingredient_quantity_check"
    CHECK ("quantity_max" IS NULL
        OR ("quantity_min" IS NOT NULL AND "quantity_max" >= "quantity_min"));
