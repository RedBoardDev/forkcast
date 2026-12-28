import { changeBasket, emptyBasket, extraSource, readBasket } from "./basket";
import { money } from "./display";
import { manualPrice } from "./price";

it("keeps local prices when bulk-applying quotes and removes retired free entries", () => {
  const mine = manualPrice("farine", "1", "1,45", "g", false, "local");
  const proposed = manualPrice("farine", "2", "2,01", "g", false, "test");
  if (!mine || !proposed) throw new Error("Missing test price");
  const result = changeBasket(
    { ...emptyBasket(), prices: { flour: mine } },
    { kind: "suggestions", prices: { flour: proposed, butter: proposed } },
  );
  expect(readBasket(JSON.stringify(result)).prices).toEqual({ flour: mine, butter: proposed });
  const extra = extraSource("1 citron", "extra:1", null);
  const withItem = changeBasket(result, { kind: "add", source: extra, units: [] });
  const tagged = changeBasket(withItem, { kind: "price", key: "line:extra:1", price: mine });
  expect(changeBasket(tagged, { kind: "remove", id: "extra:1" })).toEqual(result);
});
it("rounds half-cent prices per person before formatting", () => {
  expect(money(37 / 2)).toBe("0,19 €");
  expect(money(153 / 6)).toBe("0,26 €");
});
