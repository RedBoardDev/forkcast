import { rememberIngredient } from "@forkcast/core/contracts";
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../../../../../app/build-app";
import { createNoopCaptureQueue, fakeDb, testConfig } from "../../../../../app/test-support";
import { catalogId } from "../../domain/catalog-id";
import { rememberName } from "./db-access";
import { rememberIngredientHandler } from "./handler";

vi.mock("./db-access", () => ({ rememberName: vi.fn() }));

const save = rememberIngredientHandler({ db: fakeDb() });
const invoke = (name: string, ingredientId: string | null = null) => {
  const body = rememberIngredient.body.parse({ name, lang: "fr", ingredientId });
  return save({ body } as Parameters<typeof save>[0]);
};

describe("remembering a personal spelling", () => {
  it("requires a paired device or owner before accessing the catalog", async () => {
    const app = await buildApp({
      config: testConfig(),
      db: fakeDb(),
      captureQueue: createNoopCaptureQueue(),
    });
    try {
      const reply = await app.inject({
        method: "POST",
        url: rememberIngredient.path,
        payload: { name: "Yuzu blanc", lang: "fr", ingredientId: null },
      });
      expect(reply.statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });
  it("rejects quantities, alternatives and unsafe shortcuts to a restricted food", async () => {
    expect(
      rememberIngredient.body.safeParse({ name: "3 œufs", lang: "fr", ingredientId: null }).success,
    ).toBe(false);
    await expect(invoke("lait ou crème")).rejects.toMatchObject({ status: 400 });
    await expect(
      invoke("lait sans lactose", catalogId("ingredient", "milk")),
    ).rejects.toMatchObject({ status: 400 });
    expect(rememberName).not.toHaveBeenCalled();
  });
  it("reports collisions and missing target ids instead of replacing their owner", async () => {
    vi.mocked(rememberName).mockResolvedValueOnce("conflict").mockResolvedValueOnce("missing");
    await expect(invoke("lait", catalogId("ingredient", "cream"))).rejects.toMatchObject({
      status: 409,
    });
    await expect(
      invoke("perle de citron", catalogId("ingredient", "removed")),
    ).rejects.toMatchObject({ status: 404 });
  });
  it("returns the canonical label and id, not the spelling typed into search", async () => {
    const id = catalogId("ingredient", "zucchini");
    vi.mocked(rememberName).mockResolvedValueOnce({
      id,
      key: "zucchini",
      category: { key: "produce" },
      aliases: [
        { name: "kesäkurpitsa", lang: "fi" },
        { name: "courgette", lang: "fr" },
      ],
    });
    expect(await invoke("courjette", id)).toEqual({
      id,
      key: "zucchini",
      categoryKey: "produce",
      score: 1,
      exact: true,
      label: "courgette",
    });
  });
});
