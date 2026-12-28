-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "fuzzystrmatch";

-- Multilingual accent-insensitive text search configs
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_ts_config WHERE cfgname = 'fts_fr') THEN
        CREATE TEXT SEARCH CONFIGURATION fts_fr (COPY = pg_catalog.french);
        ALTER TEXT SEARCH CONFIGURATION fts_fr
            ALTER MAPPING FOR hword, hword_part, word WITH unaccent, french_stem;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_ts_config WHERE cfgname = 'fts_en') THEN
        CREATE TEXT SEARCH CONFIGURATION fts_en (COPY = pg_catalog.english);
        ALTER TEXT SEARCH CONFIGURATION fts_en
            ALTER MAPPING FOR hword, hword_part, word WITH unaccent, english_stem;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_ts_config WHERE cfgname = 'fts_fi') THEN
        CREATE TEXT SEARCH CONFIGURATION fts_fi (COPY = pg_catalog.finnish);
        ALTER TEXT SEARCH CONFIGURATION fts_fi
            ALTER MAPPING FOR hword, hword_part, word WITH unaccent, finnish_stem;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_ts_config WHERE cfgname = 'fts_simple') THEN
        CREATE TEXT SEARCH CONFIGURATION fts_simple (COPY = pg_catalog.simple);
        ALTER TEXT SEARCH CONFIGURATION fts_simple
            ALTER MAPPING FOR hword, hword_part, word WITH unaccent, simple;
    END IF;
END $$;

-- Add IDF weight to catalog ingredients
ALTER TABLE "ingredient"
    ADD COLUMN "idf" DOUBLE PRECISION NOT NULL DEFAULT 1.0;

-- Denormalized search index table (1:1 with recipe)
CREATE TABLE "recipe_search" (
    "recipe_id"              UUID NOT NULL,
    "language"               TEXT NOT NULL,
    "fts_config"             TEXT NOT NULL,
    "title_norm"             TEXT NOT NULL,
    "title_words"            TEXT[] NOT NULL DEFAULT '{}',
    "search_trgm_text"       TEXT NOT NULL,
    "total_min"              INTEGER,
    "ingredient_ids"         UUID[] NOT NULL DEFAULT '{}',
    "direct_ingredient_ids"  UUID[] NOT NULL DEFAULT '{}',
    "title_ingredient_ids"   UUID[] NOT NULL DEFAULT '{}',
    "primary_ingredient_ids" UUID[] NOT NULL DEFAULT '{}',
    "is_vegetarian"          BOOLEAN NOT NULL DEFAULT false,
    "is_vegan"               BOOLEAN NOT NULL DEFAULT false,
    "is_dairy_free"          BOOLEAN NOT NULL DEFAULT false,
    "is_gluten_free"         BOOLEAN NOT NULL DEFAULT false,
    "course_tags"            TEXT[] NOT NULL DEFAULT '{}',
    "season_tags"            TEXT[] NOT NULL DEFAULT '{}',
    "vibe_tags"              TEXT[] NOT NULL DEFAULT '{}',
    "score_comfort"          REAL NOT NULL DEFAULT 0,
    "score_spicy"            REAL NOT NULL DEFAULT 0,
    "score_light"            REAL NOT NULL DEFAULT 0,
    "score_fresh"            REAL NOT NULL DEFAULT 0,
    "score_budget"           REAL NOT NULL DEFAULT 0,
    "score_warm"             REAL NOT NULL DEFAULT 0,
    "score_creamy"           REAL NOT NULL DEFAULT 0,
    "tsv_lang"               TSVECTOR NOT NULL,
    "tsv_simple"             TSVECTOR NOT NULL,
    "updated_at"             TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recipe_search_pkey" PRIMARY KEY ("recipe_id"),
    CONSTRAINT "recipe_search_recipe_id_fkey"
        FOREIGN KEY ("recipe_id") REFERENCES "recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "recipe_search_fts_config_check"
        CHECK ("fts_config" IN ('fts_fr', 'fts_en', 'fts_fi', 'fts_simple'))
);

CREATE INDEX "recipe_search_tsv_lang_gin" ON "recipe_search" USING GIN ("tsv_lang");
CREATE INDEX "recipe_search_tsv_simple_gin" ON "recipe_search" USING GIN ("tsv_simple");
CREATE INDEX "recipe_search_title_trgm_gin" ON "recipe_search" USING GIN ("title_norm" gin_trgm_ops);
CREATE INDEX "recipe_search_trgm_text_gin" ON "recipe_search" USING GIN ("search_trgm_text" gin_trgm_ops);
CREATE INDEX "recipe_search_ingredient_ids_gin" ON "recipe_search" USING GIN ("ingredient_ids");
CREATE INDEX "recipe_search_title_ing_ids_gin" ON "recipe_search" USING GIN ("title_ingredient_ids");
CREATE INDEX "recipe_search_course_tags_gin" ON "recipe_search" USING GIN ("course_tags");
CREATE INDEX "recipe_search_season_tags_gin" ON "recipe_search" USING GIN ("season_tags");
CREATE INDEX "recipe_search_vibe_tags_gin" ON "recipe_search" USING GIN ("vibe_tags");
CREATE INDEX "recipe_search_total_min_idx" ON "recipe_search" ("total_min");
