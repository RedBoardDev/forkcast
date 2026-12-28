import type { ShoppingIngredient, SKaupatStore, StorePrice } from "@forkcast/core/contracts";
import { MAX_PRODUCT_NAME_SEARCHES } from "@forkcast/core/contracts";
import { emptyBasket, extraSource, summarize } from "./basket";
import { loadSuggestions, suggestionRequest } from "./suggestion-request";

const store: SKaupatStore = {
  id: "552105918",
  address: "Test",
  provider: "s-kaupat",
  name: "Test",
  slug: "test",
  chain: "alepa",
  coordinates: null,
};
const food: ShoppingIngredient = {
  id: "93338bb8-aa21-44d2-8d74-5075f241f63c",
  label: "Pomme",
  finnishName: "omena",
  aisleOrder: null,
  categoryKey: null,
  conversions: [],
};
const offer: StorePrice = {
  source: "s-kaupat",
  productId: "12345678",
  name: "Omena",
  storeId: store.id,
  storeName: store.name,
  observedAt: "2026-12-27T00:00:00.000Z",
  unit: "piece",
  loose: false,
  approximate: false,
  currency: "EUR",
  gramsPerPiece: null,
  priceCents: 40,
  size: 1,
  depositCents: 0,
};
const request = {
  ids: [
    food.id,
    ...Array.from(
      { length: MAX_PRODUCT_NAME_SEARCHES },
      (_, i) => `93338bb8-aa21-44d2-8d74-${String(i).padStart(12, "0")}`,
    ),
  ],
  names: new Map([[food.id, "omena"]]),
};

it("requests each known amount once and excludes unmeasured extras", () => {
  const list = summarize({
    ...emptyBasket(),
    sources: [
      extraSource("2 pommes", "extra:a", food),
      extraSource("150 g de pommes", "extra:b", food),
      extraSource("sel", "extra:c", { ...food, id: "salt" }),
    ],
  });
  const result = suggestionRequest(list);
  expect(result.ids).toEqual([food.id]);
  expect(result.names.get(food.id)).toBe("omena");
});
it("keeps verified offers on later failure, filtering foreign locations and unsolicited products", async () => {
  const call = jest
    .fn()
    .mockResolvedValueOnce({
      items: [
        { ingredientId: food.id, price: offer },
        { ingredientId: food.id, price: { ...offer, storeId: "513971200" } },
        { ingredientId: "13338bb8-aa21-44d2-8d74-5075f241f63c", price: offer },
      ],
      partial: false,
    })
    .mockRejectedValueOnce(new Error("offline"));
  const result = await loadSuggestions({ call }, store, request, new AbortController().signal);
  expect(call).toHaveBeenCalledTimes(2);
  expect(result).toEqual({ items: [{ ingredientId: food.id, price: offer }], partial: true });
});
it("does not start another batch once the review screen closes", async () => {
  const control = new AbortController();
  const call = jest.fn().mockImplementationOnce(async () => {
    control.abort();
    return { items: [], partial: false };
  });
  await loadSuggestions({ call }, store, request, control.signal);
  expect(call).toHaveBeenCalledTimes(1);
});
