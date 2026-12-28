-- 1. Forward data correction for metric French spoons on upgraded/reseeded databases.
INSERT INTO "unit" ("id", "dimension", "to_base", "system")
VALUES
    ('tsp_metric', 'volume', 5, 'metric'),
    ('tbsp_metric', 'volume', 15, 'metric')
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "unit_alias" ("unit_id", "lang", "text", "is_display", "is_abbrev")
VALUES
    ('tsp_metric', 'fr', 'càc', true, true),
    ('tsp_metric', 'fr', 'c. à c.', false, true),
    ('tsp_metric', 'fr', 'cc', false, true),
    ('tsp_metric', 'fr', 'cuillère à café', false, false),
    ('tsp_metric', 'fr', 'cuillerée à café', false, false),
    ('tbsp_metric', 'fr', 'càs', true, true),
    ('tbsp_metric', 'fr', 'c. à s.', false, true),
    ('tbsp_metric', 'fr', 'cs', false, true),
    ('tbsp_metric', 'fr', 'cuillère à soupe', false, false),
    ('tbsp_metric', 'fr', 'cuillerée à soupe', false, false)
ON CONFLICT ("unit_id", "lang", "text") DO NOTHING;

DELETE FROM "unit_alias"
WHERE ("unit_id" = 'tbsp' AND "lang" = 'fr' AND "text" IN ('càs', 'c. à s.', 'cs', 'cuillère à soupe', 'cuillerée à soupe'))
   OR ("unit_id" = 'tsp'  AND "lang" = 'fr' AND "text" IN ('càc', 'c. à c.', 'cc', 'cuillère à café', 'cuillerée à café'));

-- 2. Track matched duplicate recipe on capture so UI can open the existing recipe directly.
ALTER TABLE "capture"
    ADD COLUMN "duplicate_recipe_id" UUID;

ALTER TABLE "capture"
    ADD CONSTRAINT "capture_duplicate_recipe_id_fkey"
    FOREIGN KEY ("duplicate_recipe_id") REFERENCES "recipe"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 3. Renewable attachment lease for uploaded covers (distinct from content-addressed blob creation).
ALTER TABLE "asset"
    ADD COLUMN "cover_lease_until" TIMESTAMPTZ(3);
