import { type PantryNeed, pantrySchema, scanFridge } from "@forkcast/core/contracts";
import { createApiClient } from "../../lib/api/client";
import { describeCoverage, makeFood, reviewScan, toPantry } from "./fridge";

it("leaves doubtful foods off and only sends selected ingredients after review", () => {
  const rows = reviewScan({
    items: [
      { name: "œuf", quantity: 3, unit: "piece", confidence: "clear" },
      { name: "crème", quantity: 125, unit: "ml", confidence: "uncertain" },
    ],
  });
  expect(rows.map((r) => r.enabled)).toEqual([true, false]);
  const corrected = makeFood(" œuf ", "4", "piece", true, "photo-0");
  if (!corrected) throw new Error("Missing correction");
  const input = toPantry([corrected, ...rows.slice(1)], 3, false);
  expect(input).toEqual({
    items: [{ name: "œuf", quantity: 4, unit: "piece", priority: true }],
    servings: 3,
    includeOptional: false,
  });
  expect(pantrySchema.parse(input)).toEqual(input);
});

it("accepts comma decimals and unknown quantities and rejects invalid quantities", () => {
  const food = (amount: string) => makeFood("tomate", amount, "piece", false, "local");
  expect(food("1,5")).toMatchObject({ quantity: 1.5, unit: "piece" });
  expect(food(" ")).toMatchObject({ quantity: null, unit: null });
  for (const amount of ["-1", "0", "2 oeufs", "100001"]) expect(food(amount)).toBeNull();
  expect(makeFood(" ", "1", "ml", false, "local")).toBeNull();
});

it("shows missing amounts and use-up items separately from uncertain matches", () => {
  const need: PantryNeed = {
    name: "œuf",
    priority: false,
    status: "short",
    shortfall: { unit: "piece", quantity: 2 },
  };
  expect(
    describeCoverage([need, { name: "lait", status: "check", priority: true, shortfall: null }]),
  ).toEqual({
    complete: false,
    heading: "1 ingrédient à compléter",
    detail: "À finir · lait\nManque · œuf (2 pièces)\nÀ vérifier · lait",
  });
  expect(describeCoverage([{ ...need, status: "enough", shortfall: null }])).toEqual({
    complete: true,
    heading: "Tout semble disponible",
    detail: "œuf",
  });
});

it("sends a single cancellable multipart request without overriding the runtime boundary", async () => {
  const calls: RequestInit[] = [];
  const fetchFn = async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init) calls.push(init);
    return new Response(JSON.stringify({ items: [] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  const api = createApiClient({
    baseUrl: "https://fixture.invalid",
    fetch: fetchFn as typeof fetch,
  });
  const formData = new FormData();
  const controller = new AbortController();
  const result = await api.call(scanFridge, { formData, signal: controller.signal });
  expect(result).toEqual({ items: [] });
  expect(calls).toHaveLength(1);
  expect(calls[0]?.body).toBe(formData);
  expect(calls[0]?.headers).toEqual({ Accept: "application/json" });
  expect(calls[0]?.signal).toBe(controller.signal);
});
