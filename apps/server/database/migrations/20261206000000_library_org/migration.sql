-- AlterTable
ALTER TABLE "recipe"
    ADD COLUMN "is_favorite" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "to_cook" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "tag" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "name" TEXT NOT NULL,
    "name_norm" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'user',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recipe_tag" (
    "recipe_id" UUID NOT NULL,
    "tag_id" UUID NOT NULL,

    CONSTRAINT "recipe_tag_pkey" PRIMARY KEY ("recipe_id","tag_id")
);

-- CreateTable
CREATE TABLE "collection" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "name" TEXT NOT NULL,
    "name_norm" TEXT NOT NULL,
    "emoji" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "collection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collection_recipe" (
    "collection_id" UUID NOT NULL,
    "recipe_id" UUID NOT NULL,
    "added_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "collection_recipe_pkey" PRIMARY KEY ("collection_id","recipe_id")
);

-- CreateTable
CREATE TABLE "cook_log" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "recipe_id" UUID NOT NULL,
    "cooked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rating" INTEGER,
    "note" TEXT,
    "servings" INTEGER,

    CONSTRAINT "cook_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tag_kind_name_norm_key" ON "tag"("kind", "name_norm");
CREATE INDEX "recipe_tag_tag_id_idx" ON "recipe_tag"("tag_id");
CREATE UNIQUE INDEX "collection_name_norm_key" ON "collection"("name_norm");
CREATE INDEX "collection_recipe_recipe_id_idx" ON "collection_recipe"("recipe_id");
CREATE INDEX "cook_log_recipe_id_cooked_at_idx" ON "cook_log"("recipe_id", "cooked_at" DESC);

-- Partial indexes for active library facets
CREATE INDEX "recipe_active_favorite_idx" ON "recipe"("updated_at" DESC, "id" DESC)
    WHERE "deleted_at" IS NULL AND "is_favorite" = true;
CREATE INDEX "recipe_active_to_cook_idx" ON "recipe"("updated_at" DESC, "id" DESC)
    WHERE "deleted_at" IS NULL AND "to_cook" = true;
CREATE INDEX "recipe_active_total_min_idx" ON "recipe"("total_min" ASC, "id" ASC)
    WHERE "deleted_at" IS NULL;

-- AddForeignKey
ALTER TABLE "recipe_tag" ADD CONSTRAINT "recipe_tag_recipe_id_fkey"
    FOREIGN KEY ("recipe_id") REFERENCES "recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "recipe_tag" ADD CONSTRAINT "recipe_tag_tag_id_fkey"
    FOREIGN KEY ("tag_id") REFERENCES "tag"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "collection_recipe" ADD CONSTRAINT "collection_recipe_collection_id_fkey"
    FOREIGN KEY ("collection_id") REFERENCES "collection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "collection_recipe" ADD CONSTRAINT "collection_recipe_recipe_id_fkey"
    FOREIGN KEY ("recipe_id") REFERENCES "recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "cook_log" ADD CONSTRAINT "cook_log_recipe_id_fkey"
    FOREIGN KEY ("recipe_id") REFERENCES "recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-written CHECK constraints mirroring contracts
ALTER TABLE "tag" ADD CONSTRAINT "tag_kind_check"
    CHECK ("kind" IN ('user', 'season'));
ALTER TABLE "cook_log" ADD CONSTRAINT "cook_log_rating_check"
    CHECK ("rating" IS NULL OR "rating" BETWEEN 1 AND 5);
ALTER TABLE "cook_log" ADD CONSTRAINT "cook_log_servings_check"
    CHECK ("servings" IS NULL OR "servings" > 0);

-- Seed the four season tags
INSERT INTO "tag" ("name", "name_norm", "kind")
VALUES
    ('spring', 'spring', 'season'),
    ('summer', 'summer', 'season'),
    ('autumn', 'autumn', 'season'),
    ('winter', 'winter', 'season')
ON CONFLICT ("kind", "name_norm") DO NOTHING;
