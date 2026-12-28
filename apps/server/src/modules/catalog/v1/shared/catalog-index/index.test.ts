import { rememberIngredient } from "@forkcast/core/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeDb } from "../../../../../app/test-support";
import { catalogId } from "../../domain/catalog-id";
import { findUnits } from "../../routes/list-units/db-access";
import { rememberName } from "../../routes/remember-ingredient/db-access";
import { rememberIngredientHandler } from "../../routes/remember-ingredient/handler";
import { matchIngredientLines } from "../match-lines";
import { loadCatalogIngredients } from "./db-access";
import { invalidateCatalog, loadCatalogSnapshot, readFreshCatalogIndexes } from "./index";

vi.mock("../../routes/remember-ingredient/db-access", () => ({ rememberName: vi.fn() }));
vi.mock("./db-access", () => ({ loadCatalogIngredients: vi.fn() }));
vi.mock("../../routes/list-units/db-access", () => ({ findUnits: vi.fn(async () => []) }));
const food = (id: string, lang: string) => ({
  id,
  key: id,
  locked: false,
  origin: "seed",
  status: "active",
  parentId: null,
  categoryKey: null,
  idf: 1,
  aliases: [{ name: "paprika", nameNorm: "paprika", isPrimary: true, lang }],
});
const foods = [food("pepper", "fi"), food("spice", "en")];

afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});
describe("catalog snapshot lifetime", () => {
  it("coalesces reads per database, normalizes locale keys and keeps homonyms separate", async () => {
    const db = fakeDb();
    vi.mocked(loadCatalogIngredients).mockResolvedValue(foods);
    const [a, b] = await Promise.all([loadCatalogSnapshot(db), loadCatalogSnapshot(db)]);
    expect(a).toBe(b);
    expect(findUnits).toHaveBeenCalledTimes(1);
    expect(loadCatalogIngredients).toHaveBeenCalledTimes(1);
    expect(a.index("fi-FI")).toBe(b.index("FI"));
    expect(a.index("fi").aliasToIds.get("paprika")).toEqual(["pepper"]);
    expect(b.index("en").aliasToIds.get("paprika")).toEqual(["spice"]);
    expect(a.index("unknown-A")).toBe(b.index("unknown-B"));
    expect(await loadCatalogSnapshot(fakeDb())).not.toBe(a);
  });
  it("invalidates immediately after a local change and expires for external writers", async () => {
    vi.useFakeTimers();
    const db = fakeDb();
    vi.mocked(loadCatalogIngredients).mockResolvedValue(foods);
    const one = await loadCatalogSnapshot(db);
    invalidateCatalog(db);
    const two = await loadCatalogSnapshot(db);
    expect(one).not.toBe(two);
    vi.advanceTimersByTime(30001);
    expect(await loadCatalogSnapshot(db)).not.toBe(two);
  });
  it("lets a failed read retry and uses fresh rows in transactions", async () => {
    const db = fakeDb();
    vi.mocked(loadCatalogIngredients)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(foods);
    await expect(loadCatalogSnapshot(db)).rejects.toThrow("offline");
    expect((await loadCatalogSnapshot(db)).index("fr").byId.size).toBe(0);
    expect((await readFreshCatalogIndexes(db.prisma))("fr").byId.size).toBe(2);
  });
});

it("exposes a saved spelling to the next import without waiting for expiry", async () => {
  const db = fakeDb();
  const id = catalogId("ingredient", "zucchini");
  const base = {
    ...food(id, "fr"),
    key: "zucchini",
    aliases: [{ name: "courgette", nameNorm: "courgette", isPrimary: true, lang: "fr" }],
  };
  const name = "zucchini vert";
  const updated = {
    ...base,
    aliases: [...base.aliases, { name, nameNorm: name, isPrimary: false, lang: "fr" }],
  };
  vi.mocked(loadCatalogIngredients).mockResolvedValueOnce([base]).mockResolvedValueOnce([updated]);
  vi.mocked(rememberName).mockResolvedValueOnce({
    id,
    key: base.key,
    category: null,
    aliases: base.aliases,
  });
  expect((await loadCatalogSnapshot(db)).index("fr").aliasToIds.has(name)).toBe(false);
  const save = rememberIngredientHandler({ db });
  const body = rememberIngredient.body.parse({ name, lang: "fr", ingredientId: id });
  await save({ body } as Parameters<typeof save>[0]);
  const matches = await matchIngredientLines(db, { language: "fr", lines: ["2 zucchini vert"] });
  expect(matches).toMatchObject([{ bestMatchId: id, matchStatus: "matched", quantityMin: 2 }]);
  expect((await loadCatalogSnapshot(db)).index("fr").aliasToIds.get(name)).toEqual([id]);
  expect(loadCatalogIngredients).toHaveBeenCalledTimes(2);
});
