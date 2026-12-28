CREATE TABLE "recipe_provenance" (
    "id" UUID PRIMARY KEY,
    "recipe_id" UUID NOT NULL REFERENCES "recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "kind" TEXT NOT NULL CHECK ("kind" IN ('user_text', 'caption', 'page_meta', 'page_text', 'jsonld', 'transcript', 'image')),
    "ordinal" INTEGER NOT NULL,
    "text_content" TEXT,
    "asset_id" UUID REFERENCES "asset"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    CHECK (("kind" = 'image' AND "text_content" IS NULL)
        OR ("kind" <> 'image' AND "text_content" IS NOT NULL AND "asset_id" IS NULL))
);
CREATE INDEX "recipe_provenance_recipe_id_ordinal_id_idx" ON "recipe_provenance" ("recipe_id", "ordinal", "id");
CREATE INDEX "recipe_provenance_asset_id_idx" ON "recipe_provenance" ("asset_id");

-- Older JSON-LD was stored verbatim and raw images can contain EXIF. Only backfill scrubbed sources.
INSERT INTO "recipe_provenance" ("id", "recipe_id", "kind", "ordinal", "text_content", "asset_id", "created_at")
SELECT e."id", c."committed_recipe_id", e."kind", e."ordinal", e."text_content", e."asset_id", e."created_at"
FROM "capture" c
JOIN "capture_evidence" e ON e."capture_id" = c."id"
LEFT JOIN "asset" a ON a."id" = e."asset_id"
WHERE c."committed_recipe_id" IS NOT NULL AND (
    (e."kind" IN ('user_text', 'caption', 'page_meta', 'page_text', 'transcript') AND e."text_content" IS NOT NULL AND e."asset_id" IS NULL)
    OR (e."kind" = 'image' AND a."thumbhash" IS NOT NULL AND e."text_content" IS NULL)
);
CREATE INDEX "recipe_image_asset_id_idx" ON "recipe" ("image_asset_id");
