import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { z } from "zod";
import { createLocalStorage } from "./infra/adapters/storage/local-storage";
import {
  type EnvSource,
  parseDatabaseUrl,
  parseMediaDir,
  parsePublicUrl,
} from "./infra/config/env";
import { createDatabase } from "./infra/db/client";
import type { Database } from "./infra/db/port";
import { buildPairingUrl, createPairingCode } from "./modules/auth/exposed";
import { runCaptureGc } from "./modules/capture/exposed";
import { seedCatalog, seedCatalogIfPending } from "./modules/catalog/exposed";
import { findActiveDevices, revokeDevice } from "./modules/devices/exposed";
import { assertDevDatabase, seedDevRecipes } from "./modules/recipes/exposed";
import { reindexAllRecipes } from "./modules/search/exposed";

const USAGE = `Usage: forkcast <command>

Commands:
  pair                        Print a single-use pairing code and its forkcast:// URL
  devices list                List paired devices
  devices revoke <id>         Revoke a device token
  catalog seed [--if-pending] Load the bundled catalog, optionally skipping applied or newer versions
  dev seed                    Load the catalog and sample recipes into a dev or test database
  search reindex [--if-pending] Rebuild the PostgreSQL search index and ingredient IDF weights
  capture gc [--dry-run]      Release expired media, old terminal captures and unreachable assets

Set FORKCAST_DATABASE_URL or FORKCAST_DATABASE_URL_FILE for every command.
Pairing requires FORKCAST_PUBLIC_URL. Run GC with the server's FORKCAST_MEDIA_DIR.
`;

const PAGE_SIZE = 100;

const print = (line: string): void => {
  process.stdout.write(`${line}\n`);
};

const pair = async (db: Database, publicUrl: string): Promise<void> => {
  const { code, expiresAt } = await createPairingCode(db);
  print(`Pairing code: ${code}`);
  print(`Expires at:   ${expiresAt.toISOString()} (single use)`);
  print(`Pairing URL:  ${buildPairingUrl(publicUrl, code)}`);
};

const listDevices = async (db: Database): Promise<void> => {
  let afterId: string | undefined;
  let count = 0;
  for (;;) {
    const devices = await findActiveDevices(db, { afterId, take: PAGE_SIZE });
    for (const device of devices) {
      const lastSeen = device.lastSeenAt?.toISOString() ?? "never";
      print(`${device.id}  ${device.platform.padEnd(8)}  last seen ${lastSeen}  ${device.name}`);
    }
    count += devices.length;
    afterId = devices.at(-1)?.id;
    if (devices.length < PAGE_SIZE) break;
  }
  if (count === 0) print("No paired devices.");
};

const revoke = async (db: Database, id: string): Promise<void> => {
  if (!(await revokeDevice(db, id, new Date()))) {
    throw new Error(`No active device with id ${id}`);
  }
  print(`Device ${id} revoked.`);
};

const catalogSeed = async (db: Database, ifPending = false): Promise<void> => {
  const result = ifPending ? await seedCatalogIfPending(db) : await seedCatalog(db);
  if (result === null) {
    print("Catalog already up to date.");
    return;
  }
  print(
    `Catalog ${result.catalogVersion}: ${result.units} units, ${result.categories} categories, ` +
      `${result.ingredients} ingredients upserted.`,
  );
  if (result.protectedKeys.length > 0) {
    print(`Left alone (locked or user-owned): ${result.protectedKeys.join(", ")}`);
  }
};

const devSeed = async (db: Database, databaseUrl: string): Promise<void> => {
  assertDevDatabase(databaseUrl);
  await catalogSeed(db);
  const result = await seedDevRecipes(db, databaseUrl);
  print(`Dev recipes: ${result.inserted} inserted, ${result.skipped} already present.`);
};

const searchReindex = async (db: Database, ifPending: boolean): Promise<void> => {
  const count = await reindexAllRecipes(db, ifPending);
  print(`Search index rebuilt for ${count} recipe${count === 1 ? "" : "s"}.`);
};

const captureGc = async (db: Database, mediaDir: string, dryRun: boolean): Promise<void> => {
  const storage = createLocalStorage(mediaDir);
  const result = await runCaptureGc(db, storage, { dryRun });
  const prefix = dryRun ? "[dry-run] " : "";
  print(
    `${prefix}Capture GC: ${result.expiredEvidenceReleased} expired evidence released, ` +
      `${result.expiredCapturesPurged} terminal captures purged, ` +
      `${result.expiredUploads} expired upload(s), ` +
      `${result.deletedAssets} unreachable assets ${dryRun ? "eligible" : "deleted"} ` +
      `(${result.reclaimedBytes} bytes).`,
  );
  if (result.storageErrors > 0) {
    print(`Warning: ${result.storageErrors} storage file removal error(s).`);
    process.exitCode = 1;
  }
};

const selectCommand = (
  source: EnvSource,
  positionals: string[],
  dryRun: boolean,
  ifPending: boolean,
): ((db: Database, databaseUrl: string) => Promise<void>) => {
  const [command, subcommand, argument] = positionals;
  if (command === "catalog" && subcommand === "seed" && argument === undefined && !dryRun) {
    return (db) => catalogSeed(db, ifPending);
  }
  if (command === "search" && subcommand === "reindex" && argument === undefined && !dryRun) {
    return (db) => searchReindex(db, ifPending);
  }
  if (ifPending)
    throw new Error("--if-pending is only supported by catalog seed or search reindex");
  if (command === "capture" && subcommand === "gc" && argument === undefined) {
    const mediaDir = parseMediaDir(source);
    return (db) => captureGc(db, mediaDir, dryRun);
  }
  if (dryRun) throw new Error("--dry-run is only supported by capture gc");
  if (command === "pair" && subcommand === undefined) {
    const publicUrl = parsePublicUrl(source);
    return (db) => pair(db, publicUrl);
  }
  if (command === "devices" && subcommand === "revoke" && positionals.length <= 3) {
    if (argument === undefined || !z.uuid().safeParse(argument).success) {
      throw new Error("devices revoke needs a device id (a UUID)");
    }
    return (db) => revoke(db, argument);
  }
  if (positionals.length !== 2) throw new Error(USAGE);
  if (command === "devices" && subcommand === "list") return listDevices;
  if (command === "dev" && subcommand === "seed") return devSeed;
  throw new Error(USAGE);
};

export const runCli = async (args: string[], source: EnvSource): Promise<void> => {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      "dry-run": { type: "boolean", default: false },
      "if-pending": { type: "boolean", default: false },
    },
  });
  if (values.help === true || positionals.length === 0) {
    print(USAGE);
    return;
  }
  const run = selectCommand(
    source,
    positionals,
    values["dry-run"] === true,
    values["if-pending"] === true,
  );
  const databaseUrl = parseDatabaseUrl(source, (path) => readFileSync(path, "utf8"));
  const db = createDatabase(databaseUrl);
  try {
    await run(db, databaseUrl);
  } finally {
    await db.close();
  }
};

if (import.meta.main) {
  runCli(process.argv.slice(2), process.env).catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
