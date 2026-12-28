import { defineConfig, env } from "prisma/config";

export default defineConfig({
  schema: "prisma/schemas",
  migrations: { path: "migrations" },
  datasource: { url: env("FORKCAST_DATABASE_URL") },
});
