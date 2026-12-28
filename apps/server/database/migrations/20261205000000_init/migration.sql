-- CreateTable
CREATE TABLE "instance" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "instance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "setting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,

    CONSTRAINT "setting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "data_migration" (
    "id" TEXT NOT NULL,
    "applied_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "catalog_version" TEXT,

    CONSTRAINT "data_migration_pkey" PRIMARY KEY ("id")
);

-- Hand-written: `instance` holds exactly one row, the instanceId reported by GET /v1/meta.
CREATE UNIQUE INDEX "instance_single_row" ON "instance" ((true));
INSERT INTO "instance" DEFAULT VALUES;
