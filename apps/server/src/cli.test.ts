import { beforeEach, describe, expect, it, vi } from "vitest";
import { runCli } from "./cli";

const mocks = vi.hoisted(() => {
  const close = vi.fn();
  return {
    close,
    createDatabase: vi.fn(() => ({ close })),
    seedCatalog: vi.fn(),
    seedCatalogIfPending: vi.fn(async () => null),
    createLocalStorage: vi.fn(() => ({})),
    runCaptureGc: vi.fn(async () => ({
      expiredEvidenceReleased: 0,
      expiredCapturesPurged: 0,
      expiredUploads: 0,
      deletedAssets: 0,
      reclaimedBytes: 0,
      storageErrors: 0,
    })),
  };
});

vi.mock("./infra/db/client", () => ({ createDatabase: mocks.createDatabase }));
vi.mock("./infra/adapters/storage/local-storage", () => ({
  createLocalStorage: mocks.createLocalStorage,
}));
vi.mock("./modules/capture/exposed", () => ({ runCaptureGc: mocks.runCaptureGc }));
vi.mock("./modules/catalog/exposed", () => ({
  seedCatalog: mocks.seedCatalog,
  seedCatalogIfPending: mocks.seedCatalogIfPending,
}));

const database = { FORKCAST_DATABASE_URL: "postgresql://db.example.test/forkcast" };

describe("administrative CLI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("can apply pending catalog changes in a database-only migrator", async () => {
    await runCli(["catalog", "seed", "--if-pending"], database);
    expect(mocks.seedCatalogIfPending).toHaveBeenCalledOnce();
    expect(mocks.seedCatalog).not.toHaveBeenCalled();
    expect(mocks.close).toHaveBeenCalledOnce();
  });

  it("guards dev seed before the catalog can change", async () => {
    await expect(runCli(["dev", "seed"], database)).rejects.toThrow(/Refusing/);
    expect(mocks.seedCatalog).not.toHaveBeenCalled();
    expect(mocks.close).toHaveBeenCalledOnce();
  });

  it("passes the selected media directory and dry-run mode to GC", async () => {
    await runCli(["capture", "gc", "--dry-run"], { ...database, FORKCAST_MEDIA_DIR: "/media" });
    expect(mocks.createLocalStorage).toHaveBeenCalledWith("/media");
    expect(mocks.runCaptureGc).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
      dryRun: true,
    });
  });

  it.each([
    [["catalog", "seed", "--dry-run"], /--dry-run/],
    [["dev", "seed", "--if-pending"], /--if-pending/],
    [["capture", "gc", "dry-run"], /Usage/],
    [["devices", "revoke", "invalid"], /UUID/],
    [["pair"], /FORKCAST_PUBLIC_URL/],
  ] as const)("rejects %j before opening the database", async (args, message) => {
    await expect(runCli([...args], database)).rejects.toThrow(message);
    expect(mocks.createDatabase).not.toHaveBeenCalled();
  });
});
