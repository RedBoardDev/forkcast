import type { FastifyInstance } from "fastify";
import type { CaptureAdapters } from "../../app/deps";
import { createDatabase } from "../../infra/db/client";
import type { Database } from "../../infra/db/port";
import { buildApp } from "../build-app";
import { createNoopCaptureQueue } from "../test-support";
import { integrationConfig } from "./config";

const config = integrationConfig();

/** One connection pool per test file, closed by `setup.ts`. */
export const integrationDb: Database = createDatabase(config.databaseUrl);

export const buildIntegrationApp = (
  overrides: Partial<CaptureAdapters> = {},
): Promise<FastifyInstance> =>
  buildApp({ config, db: integrationDb, captureQueue: createNoopCaptureQueue(), ...overrides });

/**
 * Rows written by migrations and by the catalog seed in `global-setup.ts`, which tests keep.
 * Seeding once per run is cheaper than reseeding before every test; a test that changes a
 * catalog row restores it.
 */
const PRESERVED_TABLES: ReadonlySet<string> = new Set([
  "_prisma_migrations",
  "instance",
  "data_migration",
  "unit",
  "unit_alias",
  "ingredient_category",
  "ingredient",
  "ingredient_alias",
  "ingredient_conversion",
  "tag",
]);

export const truncateTables = async (): Promise<void> => {
  const rows = await integrationDb.prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'`;
  const tables = rows
    .map((row) => row.tablename)
    .filter((name) => !PRESERVED_TABLES.has(name))
    .map((name) => `"${name.replaceAll('"', '""')}"`);
  if (tables.length > 0) {
    await integrationDb.prisma.$executeRawUnsafe(`TRUNCATE ${tables.join(", ")} CASCADE`);
  }
  await integrationDb.prisma.tag.deleteMany({ where: { kind: { not: "season" } } });
};
