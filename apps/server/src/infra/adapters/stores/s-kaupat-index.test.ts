import { describe, expect, it } from "vitest";
import { createProductIndex } from "./s-kaupat-index";

const entry = (id: string, label: string) => ({ id, label });
describe("indexed product selection", () => {
  const search = createProductIndex([
    entry("fat", "kotimaista taysmaito 1l"),
    entry("milk", "kotimaista maito 1l"),
    entry("oat", "kauramaito 1l"),
    entry("soap", "maito saippua 150ml"),
    entry("milk", "maito perhepakkaus"),
    entry("false", "mai ait ito"),
    entry("red", "punainen paprika 3 kpl"),
    entry("green", "vihrea paprika 1 kpl"),
  ]);
  it("keeps compound words searchable and checks the whole term after looking up fragments", () => {
    expect(search("maito", 1)).toEqual(["milk"]);
    expect(new Set(search("maito"))).toEqual(new Set(["milk", "fat", "oat"]));
    expect(search("maito")).toHaveLength(3);
    expect(search("täysmaito")).toEqual(["fat"]);
  });
  it("requires every term, supports short prefixes and retains Finnish characters", () => {
    expect(search("vi päp")).toEqual(["green"]);
    expect(search("paprika 3 k")).toEqual(["red"]);
    expect(search("paprika punainen vihreä")).toEqual([]);
    expect(search("")).toEqual([]);
  });
  it("keeps at most six unique product ids, including a better label for an existing id", () => {
    const rank = createProductIndex([
      ...Array.from({ length: 12 }, (_, i) => entry(String(i), "pitka tuotemerkki suola 500g")),
      entry("2", "suola"),
      entry("15", "xtra suola 100g"),
    ]);
    expect(rank("suola", 50)).toEqual(["2", "15", "0", "1", "3", "4"]);
  });
});
