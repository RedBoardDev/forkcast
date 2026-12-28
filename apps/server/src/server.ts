import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildApp } from "./app/build-app";
import { isConfigError, parseEnv } from "./infra/config/env";
import { createDatabase } from "./infra/db/client";

const main = async (): Promise<void> => {
  const config = parseEnv(process.env, (path) => readFileSync(path, "utf8"));
  const db = createDatabase(config.databaseUrl);

  const webDir = resolve(import.meta.dirname, "../web");
  const app = await buildApp({ config, db, ...(existsSync(webDir) ? { webDir } : {}) });

  let stopping = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (stopping) return;
    stopping = true;
    app.log.info({ signal }, "shutting down");
    try {
      await app.close();
    } finally {
      await db.close();
    }
  };
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.on(signal, () => {
      void shutdown(signal).catch(() => {
        app.log.error("Shutdown failed");
        process.exitCode = 1;
      });
    });
  }

  await db.ping();
  await app.listen({ host: config.host, port: config.port });
};

main().catch((error: unknown) => {
  if (isConfigError(error)) {
    process.stderr.write(`${error.message}\n`);
  } else {
    process.stderr.write(
      `Boot failed: ${error instanceof Error ? error.message : String(error)}\n`,
    );
  }
  process.exit(1);
});
