import { splitIntoColumns } from "./masonry";

const card = (title: string) => ({ title, meta: "40 min" });

describe("splitIntoColumns", () => {
  it("keeps every item once, in reading order within each column", () => {
    const items = ["a", "b", "c", "d", "e"].map(card);
    const [left, right] = splitIntoColumns(items);
    expect([...left, ...right].map((i) => i.title).sort()).toEqual(["a", "b", "c", "d", "e"]);
    expect(left.map((i) => i.title)).toEqual(["a", "c", "e"]);
  });

  it("sends the next card to the shorter column after a long title", () => {
    const [left, right] = splitIntoColumns([
      card("Curry de pois chiches au lait de coco et épinards"),
      card("Soupe"),
      card("Tarte"),
    ]);
    expect(left.map((i) => i.title)).toEqual(["Curry de pois chiches au lait de coco et épinards"]);
    expect(right.map((i) => i.title)).toEqual(["Soupe", "Tarte"]);
  });
});

it("accounts for cuisine and caps the height at two visible title lines", () => {
  const withCuisine = { ...card("Tarte"), cuisine: "française" };
  expect(splitIntoColumns([withCuisine, card("B"), card("C")])[1]).toHaveLength(2);
  const items = [card("a".repeat(300)), card("B"), card("C"), card("D")];
  expect(splitIntoColumns(items)[0]).toEqual([items[0], items[3]]);
});

it("balances desktop cards across three columns without losing the reading order", () => {
  const items = ["a", "b", "c", "d", "e", "f"].map(card);
  expect(splitIntoColumns(items, true)).toEqual([
    [items[0], items[3]],
    [items[1], items[4]],
    [items[2], items[5]],
  ]);
});
