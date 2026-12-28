import { globalSearch } from "@forkcast/core/contracts";
import { DEFAULT_LIBRARY_FILTERS } from "../library/queries";
import { dietSuggestion, searchInput } from "./search-input";

it("keeps a natural query and combines facets without sending inactive fields", () => {
  expect(searchInput(DEFAULT_LIBRARY_FILTERS)).toEqual({ q: "", lang: "fr", limit: 30 });
  const id = "00000000-0000-4000-8000-000000000001";
  const request = searchInput(
    {
      ...DEFAULT_LIBRARY_FILTERS,
      q: "  curry sans gluten ",
      view: "favorites",
      maxTime: 15,
      collectionId: id,
      tagId: id,
      cuisine: "indienne",
      season: "winter",
      minRating: 3,
    },
    id,
  );
  expect(request).toEqual({
    q: "curry sans gluten",
    lang: "fr",
    limit: 30,
    favorite: true,
    maxTime: 15,
    collectionId: id,
    tagId: id,
    cuisine: "indienne",
    season: "winter",
    minRating: 3,
    ingredientId: id,
  });
  expect(globalSearch.query.parse(request)).toEqual(request);
});

it("adds and removes a complete dietary phrase without changing partial matches", () => {
  expect(dietSuggestion("pâtes", "Sans gluten")).toEqual({
    active: false,
    next: "pâtes Sans gluten",
  });
  expect(dietSuggestion("pâtes sans gluten rapides", "Sans gluten")).toEqual({
    active: true,
    next: "pâtes rapides",
  });
  expect(dietSuggestion("veganisme", "Vegan").active).toBe(false);
});
