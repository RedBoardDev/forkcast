import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createDatabase } from "../../infra/db/client";
import { seedCatalog } from "../../modules/catalog/exposed";
import { integrationConfig } from "./config";

/**
 * Applies the migrations once per run, exactly as the `migrate` service does, then loads the
 * catalog seed. `truncateTables` keeps the catalog tables, so every test sees the seed.
 */
export default async function setup(): Promise<void> {
  const config = integrationConfig();
  execFileSync("pnpm", ["run", "db:migrate:deploy"], {
    cwd: fileURLToPath(new URL("../../..", import.meta.url)),
    stdio: "inherit",
  });
  const db = createDatabase(config.databaseUrl);
  try {
    await seedCatalog(db);
  } finally {
    await db.close();
  }
}
