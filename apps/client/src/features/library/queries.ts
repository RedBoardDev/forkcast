import {
  getLibraryFacets,
  listCookLogs,
  listRecipes,
  type RecipeSort,
  type RecipeSummary,
  type Season,
} from "@forkcast/core/contracts";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import type { ApiClient } from "../../lib/api/client";
import { strings } from "../../lib/strings";

type RecipePage = { readonly items: readonly RecipeSummary[]; readonly nextCursor: string | null };

const PAGE_SIZE = 30;

type LibrarySystemView = "all" | "favorites" | "toCook" | "recent";

export interface LibraryFilters {
  readonly view: LibrarySystemView;
  readonly sort: RecipeSort;
  readonly collectionId: string | null;
  readonly tagId: string | null;
  readonly season: Season | null;
  readonly cuisine: string | null;
  readonly maxTime: number | null;
  readonly minRating: number | null;
  readonly q: string;
}

export const DEFAULT_LIBRARY_FILTERS: LibraryFilters = {
  view: "all",
  sort: "recent",
  collectionId: null,
  tagId: null,
  season: null,
  cuisine: null,
  maxTime: null,
  minRating: null,
  q: "",
};

export const countActiveSheetFilters = (filters: LibraryFilters): number =>
  [
    filters.season !== null,
    filters.cuisine !== null,
    filters.maxTime !== null,
    filters.minRating !== null,
    filters.tagId !== null,
  ].filter(Boolean).length;

export const hasAnyActiveFilter = (filters: LibraryFilters): boolean =>
  filters.view !== "all" ||
  filters.collectionId !== null ||
  filters.q.trim() !== "" ||
  countActiveSheetFilters(filters) > 0;

export const filterParams = (filters: LibraryFilters) => ({
  ...(filters.view === "favorites" ? { favorite: true } : {}),
  ...(filters.view === "toCook" ? { toCook: true } : {}),
  ...(filters.collectionId === null ? {} : { collectionId: filters.collectionId }),
  ...(filters.tagId === null ? {} : { tagId: filters.tagId }),
  ...(filters.season === null ? {} : { season: filters.season }),
  ...(filters.cuisine === null ? {} : { cuisine: filters.cuisine }),
  ...(filters.maxTime === null ? {} : { maxTime: filters.maxTime }),
  ...(filters.minRating === null ? {} : { minRating: filters.minRating }),
});

export const recentRecipes = (page: RecipePage, now: number): RecipePage => {
  // The facets count covers 14 days. The recent sort itself has no lower bound.
  const cutoff = now - 14 * 86400000;
  const items = page.items.filter((item) => Date.parse(item.updatedAt) >= cutoff);
  return { items, nextCursor: items.length === page.items.length ? page.nextCursor : null };
};

export const recipeListOptions = (
  api: ApiClient,
  filters: LibraryFilters = DEFAULT_LIBRARY_FILTERS,
) =>
  infiniteQueryOptions({
    queryKey: ["recipes", "list", api.baseUrl, filters],
    queryFn: async ({ pageParam }) => {
      const page = await api.call(listRecipes, {
        query: {
          limit: PAGE_SIZE,
          sort: filters.view === "recent" ? "recent" : filters.sort,
          ...filterParams(filters),
          ...(filters.q.trim() === "" ? {} : { q: filters.q.trim() }),
          ...(pageParam === null ? {} : { cursor: pageParam }),
        },
      });
      return filters.view === "recent" ? recentRecipes(page, Date.now()) : page;
    },
    initialPageParam: null as string | null,
    getNextPageParam: (last: RecipePage) => last.nextCursor,
  });

export const libraryFacetsOptions = (api: ApiClient) =>
  queryOptions({
    queryKey: ["library", "facets", api.baseUrl],
    queryFn: () => api.call(getLibraryFacets),
  });

export const cookLogsOptions = (api: ApiClient, recipeId: string) =>
  queryOptions({
    queryKey: ["recipes", "cook-logs", api.baseUrl, recipeId],
    queryFn: () => api.call(listCookLogs, { params: { id: recipeId } }),
  });

export interface RecipeCard {
  readonly id: string;
  readonly title: string;
  readonly meta: string;
  readonly cuisine: string | null;
  readonly rating: number | null;
  readonly isFavorite: boolean;
  readonly toCook: boolean;
  readonly imageAssetId: string | null;
  readonly imageThumbhash: string | null;
  readonly placeholderIndex: number;
}

/** Stable small hash of the id: the same recipe always gets the same placeholder colour. */
export const placeholderIndex = (id: string, palette: number): number => {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % palette;
};

export const PLACEHOLDER_COUNT = 5;

const toRecipeCard = (summary: RecipeSummary): RecipeCard => ({
  id: summary.id,
  title: summary.title,
  meta: [
    summary.totalMin === null ? null : strings.minutes(summary.totalMin),
    summary.servings === null ? null : strings.library.servings(summary.servings),
  ]
    .filter((part): part is string => part !== null)
    .join(" · "),
  cuisine: summary.cuisine,
  rating: summary.rating,
  isFavorite: summary.isFavorite,
  toCook: summary.toCook,
  imageAssetId: summary.imageAssetId,
  imageThumbhash: summary.imageThumbhash ?? null,
  placeholderIndex: placeholderIndex(summary.id, PLACEHOLDER_COUNT),
});

/** Flattens the loaded pages in order. A recipe repeated across pages appears once. */
export const flattenRecipePages = (pages: readonly RecipePage[] | undefined): RecipeCard[] => {
  const seen = new Set<string>();
  const cards: RecipeCard[] = [];
  for (const page of pages ?? []) {
    for (const item of page.items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      cards.push(toRecipeCard(item));
    }
  }
  return cards;
};
