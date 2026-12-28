import type { RecipeSummary } from "@forkcast/core/contracts";
import {
  countActiveSheetFilters,
  DEFAULT_LIBRARY_FILTERS,
  flattenRecipePages,
  hasAnyActiveFilter,
  PLACEHOLDER_COUNT,
  placeholderIndex,
  recentRecipes,
  recipeListOptions,
} from "./queries";

const summary = (id: string, overrides: Partial<RecipeSummary> = {}): RecipeSummary => ({
  id,
  title: `Recette ${id}`,
  cuisine: "française",
  servings: 4,
  totalMin: 45,
  rating: 4,
  isFavorite: false,
  toCook: false,
  cookCount: 0,
  sourceKind: "web",
  imageAssetId: null,
  tags: [],
  collectionIds: [],
  updatedAt: "2026-12-01T10:00:00.000Z",
  ...overrides,
});

describe("library pagination and filters", () => {
  it("flattens pages in order and drops duplicates", () => {
    const cards = flattenRecipePages([
      { items: [summary("a"), summary("b")], nextCursor: "c1" },
      { items: [summary("b"), summary("c")], nextCursor: null },
    ]);
    expect(cards.map((c) => c.id)).toEqual(["a", "b", "c"]);
    expect(flattenRecipePages(undefined)).toEqual([]);
  });

  it("formats time and servings, skipping unknown values", () => {
    const [full, bare, long] = flattenRecipePages([
      {
        items: [
          summary("a"),
          summary("b", { servings: null, totalMin: null }),
          summary("c", { totalMin: 95, servings: 1 }),
        ],
        nextCursor: null,
      },
    ]);
    expect(full?.meta).toBe("45 min · 4 pers.");
    expect(bare?.meta).toBe("");
    expect(long?.meta).toBe("1 h 35 · 1 pers.");
  });

  it("uses nextCursor as the next page param", () => {
    const options = recipeListOptions({
      baseUrl: "https://x",
      call: jest.fn(),
      uploadCapture: jest.fn(),
      uploadCover: jest.fn(),
      assetImageSource: jest.fn(),
    });
    expect(options.getNextPageParam({ items: [], nextCursor: "c2" }, [], null, [])).toBe("c2");
    expect(options.getNextPageParam({ items: [], nextCursor: null }, [], null, [])).toBeNull();
  });

  it("picks a deterministic placeholder colour", () => {
    const id = "3f1c2a9e-0000-4000-8000-000000000001";
    expect(placeholderIndex(id, PLACEHOLDER_COUNT)).toBe(placeholderIndex(id, PLACEHOLDER_COUNT));
    expect(placeholderIndex(id, PLACEHOLDER_COUNT)).toBeLessThan(PLACEHOLDER_COUNT);
  });

  it("counts active sheet filters accurately", () => {
    expect(countActiveSheetFilters(DEFAULT_LIBRARY_FILTERS)).toBe(0);
    expect(hasAnyActiveFilter(DEFAULT_LIBRARY_FILTERS)).toBe(false);
    expect(
      countActiveSheetFilters({
        ...DEFAULT_LIBRARY_FILTERS,
        maxTime: 30,
        season: "summer",
        minRating: 4,
      }),
    ).toBe(3);
    expect(hasAnyActiveFilter({ ...DEFAULT_LIBRARY_FILTERS, view: "favorites" })).toBe(true);
  });
});

it("stops pagination where the recent view reaches recipes older than the facet window", () => {
  const now = Date.parse("2026-12-15T10:00:00Z");
  const recent = summary("recent", { updatedAt: "2026-12-01T10:00:00Z" });
  const earlier = summary("earlier", { updatedAt: "2026-12-01T09:59:59Z" });
  expect(recentRecipes({ items: [recent], nextCursor: "next" }, now).nextCursor).toBe("next");
  expect(recentRecipes({ items: [recent, earlier], nextCursor: "next" }, now)).toEqual({
    items: [recent],
    nextCursor: null,
  });
});
