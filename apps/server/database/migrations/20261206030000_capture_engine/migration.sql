-- Assets (content-addressed local media)
CREATE TABLE "asset" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "sha256" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "storage_key" TEXT NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "duration_ms" INTEGER,
    "thumbhash" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3),

    CONSTRAINT "asset_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "asset_bytes_check" CHECK ("bytes" > 0),
    CONSTRAINT "asset_width_check" CHECK ("width" IS NULL OR "width" > 0),
    CONSTRAINT "asset_height_check" CHECK ("height" IS NULL OR "height" > 0),
    CONSTRAINT "asset_duration_ms_check" CHECK ("duration_ms" IS NULL OR "duration_ms" >= 0)
);

CREATE UNIQUE INDEX "asset_sha256_key" ON "asset"("sha256");
CREATE UNIQUE INDEX "asset_storage_key_key" ON "asset"("storage_key");

-- Derived asset variants (thumbnails, crops)
CREATE TABLE "asset_variant" (
    "parent_id" UUID NOT NULL,
    "variant" TEXT NOT NULL,
    "transform_rev" INTEGER NOT NULL,
    "child_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_variant_pkey" PRIMARY KEY ("parent_id", "variant", "transform_rev"),
    CONSTRAINT "asset_variant_parent_id_fkey"
        FOREIGN KEY ("parent_id") REFERENCES "asset"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "asset_variant_child_id_fkey"
        FOREIGN KEY ("child_id") REFERENCES "asset"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "asset_variant_child_id_idx" ON "asset_variant"("child_id");

-- Capture jobs & drafts
CREATE TABLE "capture" (
    "id" UUID NOT NULL,
    "input_kind" TEXT NOT NULL,
    "intent" TEXT NOT NULL DEFAULT 'extract',
    "status" TEXT NOT NULL,
    "run_no" INTEGER NOT NULL DEFAULT 1,
    "attempt_token" INTEGER NOT NULL DEFAULT 0,
    "job_id" TEXT,
    "source_kind" TEXT,
    "source_url" TEXT,
    "source_url_norm" TEXT,
    "locale_hint" TEXT,
    "title_hint" TEXT,
    "draft_version" INTEGER NOT NULL DEFAULT 0,
    "draft_json" JSONB,
    "reason_code" TEXT,
    "error_message" TEXT,
    "committed_recipe_id" UUID,
    "supersedes_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3),

    CONSTRAINT "capture_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "capture_input_kind_check"
        CHECK ("input_kind" IN ('text', 'url', 'audio', 'image', 'video', 'prompt')),
    CONSTRAINT "capture_intent_check"
        CHECK ("intent" IN ('extract', 'generate')),
    CONSTRAINT "capture_status_check"
        CHECK ("status" IN ('queued', 'acquiring', 'converting', 'needs_input', 'draft_ready', 'committed', 'failed', 'discarded')),
    CONSTRAINT "capture_run_no_check" CHECK ("run_no" >= 1),
    CONSTRAINT "capture_attempt_token_check" CHECK ("attempt_token" >= 0),
    CONSTRAINT "capture_draft_version_check" CHECK ("draft_version" >= 0),
    CONSTRAINT "capture_source_kind_check"
        CHECK ("source_kind" IS NULL OR "source_kind" IN ('web', 'social', 'book', 'person', 'other')),
    CONSTRAINT "capture_reason_code_check"
        CHECK ("reason_code" IS NULL OR "reason_code" IN (
            'INSUFFICIENT_CONTENT',
            'LOGIN_WALL',
            'MULTIPLE_RECIPES',
            'DUPLICATE_URL',
            'BUDGET_REACHED',
            'AI_UNCONFIGURED',
            'ASR_UNCONFIGURED',
            'FETCH_FAILED',
            'UNREADABLE_MEDIA',
            'EXTRACTION_FAILED',
            'MEDIA_EXPIRED'
        )),
    CONSTRAINT "capture_committed_recipe_id_fkey"
        FOREIGN KEY ("committed_recipe_id") REFERENCES "recipe"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "capture_supersedes_id_fkey"
        FOREIGN KEY ("supersedes_id") REFERENCES "capture"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "capture_supersedes_id_unique"
    ON "capture"("supersedes_id") WHERE "supersedes_id" IS NOT NULL;
CREATE INDEX "capture_updated_at_id_idx" ON "capture"("updated_at" DESC, "id" DESC);
CREATE INDEX "capture_status_updated_at_idx" ON "capture"("status", "updated_at" DESC);
CREATE INDEX "capture_source_url_norm_idx" ON "capture"("source_url_norm");

-- Normalized capture evidence
CREATE TABLE "capture_evidence" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "capture_id" UUID NOT NULL,
    "part_key" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "text_content" TEXT,
    "asset_id" UUID,
    "meta" JSONB,
    "inherited_from_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3),

    CONSTRAINT "capture_evidence_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "capture_evidence_ordinal_check" CHECK ("ordinal" >= 0),
    CONSTRAINT "capture_evidence_kind_check"
        CHECK ("kind" IN ('user_text', 'page_meta', 'caption', 'jsonld', 'page_text', 'audio', 'image', 'video', 'transcript')),
    CONSTRAINT "capture_evidence_capture_id_fkey"
        FOREIGN KEY ("capture_id") REFERENCES "capture"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "capture_evidence_asset_id_fkey"
        FOREIGN KEY ("asset_id") REFERENCES "asset"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "capture_evidence_inherited_from_id_fkey"
        FOREIGN KEY ("inherited_from_id") REFERENCES "capture"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "capture_evidence_capture_id_part_key_ordinal_kind_key"
    ON "capture_evidence"("capture_id", "part_key", "ordinal", "kind");
CREATE INDEX "capture_evidence_asset_id_idx" ON "capture_evidence"("asset_id");

-- AI & ASR spend budget ledger (micro-USD)
CREATE TABLE "ai_usage_ledger" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "billing_month" TEXT NOT NULL,
    "capture_id" UUID,
    "task" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "reserved_micro_usd" BIGINT NOT NULL,
    "actual_micro_usd" BIGINT,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "audio_seconds" NUMERIC(10, 2),
    "latency_ms" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_ledger_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ai_usage_ledger_billing_month_check" CHECK ("billing_month" ~ '^[0-9]{4}-[0-9]{2}$'),
    CONSTRAINT "ai_usage_ledger_status_check"
        CHECK ("status" IN ('reserved', 'settled', 'released', 'failed')),
    CONSTRAINT "ai_usage_ledger_reserved_micro_usd_check" CHECK ("reserved_micro_usd" >= 0),
    CONSTRAINT "ai_usage_ledger_actual_micro_usd_check"
        CHECK ("actual_micro_usd" IS NULL OR "actual_micro_usd" >= 0),
    CONSTRAINT "ai_usage_ledger_capture_id_fkey"
        FOREIGN KEY ("capture_id") REFERENCES "capture"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "ai_usage_ledger_billing_month_status_idx"
    ON "ai_usage_ledger"("billing_month", "status");
CREATE INDEX "ai_usage_ledger_capture_id_idx" ON "ai_usage_ledger"("capture_id");

-- Wire deferred foreign keys on recipe (safely clear any orphan IDs first)
UPDATE "recipe" SET "capture_id" = NULL
WHERE "capture_id" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "capture" c WHERE c."id" = "recipe"."capture_id");

UPDATE "recipe" SET "image_asset_id" = NULL
WHERE "image_asset_id" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "asset" a WHERE a."id" = "recipe"."image_asset_id");

ALTER TABLE "recipe"
    ADD CONSTRAINT "recipe_capture_id_fkey"
    FOREIGN KEY ("capture_id") REFERENCES "capture"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "recipe"
    ADD CONSTRAINT "recipe_image_asset_id_fkey"
    FOREIGN KEY ("image_asset_id") REFERENCES "asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;
