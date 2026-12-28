import type { Config } from "../../infra/config/env";
import { testConfig } from "../test-support";

/**
 * Integration tests truncate tables, so they refuse any database whose name does not end
 * in `_test`. That keeps a stray `FORKCAST_DATABASE_URL` from wiping a real database.
 */
export const integrationConfig = (): Config => {
  const databaseUrl = process.env.FORKCAST_DATABASE_URL;
  if (databaseUrl === undefined || databaseUrl === "") {
    throw new Error("Integration tests need FORKCAST_DATABASE_URL (a disposable *_test database)");
  }
  if (!new URL(databaseUrl).pathname.endsWith("_test")) {
    throw new Error("Integration tests only run against a database whose name ends in _test");
  }
  return testConfig({ FORKCAST_DATABASE_URL: databaseUrl });
};
