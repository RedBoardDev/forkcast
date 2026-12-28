import { createCollection, deleteCollection } from "@forkcast/core/contracts";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { drainOutbox, isDurableOffline, useOutboxEntries } from "../../../features/capture/outbox";
import { captureListOptions, countDrafts, draftActivity } from "../../../features/capture/queries";
import { FilterModal, ManageCollectionsModal } from "../../../features/library/modals";
import {
  countActiveSheetFilters,
  DEFAULT_LIBRARY_FILTERS,
  flattenRecipePages,
  hasAnyActiveFilter,
  type LibraryFilters,
  libraryFacetsOptions,
  recipeListOptions,
} from "../../../features/library/queries";
import { isApiError } from "../../../lib/api/client";
import { useApi, useSession } from "../../../lib/api/session";
import { updatePreferences, usePreferences } from "../../../lib/preferences";
import { strings } from "../../../lib/strings";
import {
  AppText,
  Button,
  EmptyState,
  GlassIconButton,
  Icon,
  Loading,
  PhotoCardGrid,
  type PhotoCardItem,
  Segments,
  Tactile,
  useTokens,
} from "../../../ui";

export default function LibraryScreen() {
  const api = useApi();
  const insets = useSafeAreaInsets();
  const { state } = useSession();
  const router = useRouter();
  const tokens = useTokens();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{
    collectionId?: string;
    tagId?: string;
    cuisine?: string;
    view?: string;
  }>();

  const [filters, setFilters] = useState<LibraryFilters>(DEFAULT_LIBRARY_FILTERS);

  const compact = usePreferences((s) => s.compact);
  const [draft, setDraft] = useState<{ filters: LibraryFilters; compact: boolean } | null>(null);
  const openFilters = () => setDraft({ filters, compact });
  const chooseLayout = (list: boolean) => {
    updatePreferences({ compact: list });
  };
  const changeDraft = (patch: Partial<LibraryFilters>) =>
    setDraft((current) =>
      current ? { ...current, filters: { ...current.filters, ...patch } } : null,
    );
  const [collectionsOpen, setCollectionsOpen] = useState(false);

  // Apply deep-linked filter params cleanly when navigating from Global Search.
  useEffect(() => {
    if (params.collectionId || params.tagId || params.cuisine || params.view) {
      setFilters({
        ...DEFAULT_LIBRARY_FILTERS,
        collectionId: params.collectionId ?? null,
        tagId: params.tagId ?? null,
        cuisine: params.cuisine ?? null,
        view:
          params.view === "favorites" || params.view === "toCook" || params.view === "recent"
            ? params.view
            : "all",
      });
    }
  }, [params.collectionId, params.tagId, params.cuisine, params.view]);

  const query = useInfiniteQuery(recipeListOptions(api, filters));
  const facets = useQuery(libraryFacetsOptions(api));
  const capturesQuery = useInfiniteQuery(captureListOptions(api));
  const refreshLibrary = () =>
    Promise.all([query.refetch(), facets.refetch(), capturesQuery.refetch()]);
  const instanceId = state.status === "paired" ? state.session.instanceId : null;
  const pendingOutbox = useOutboxEntries(instanceId);
  const draftsCount = countDrafts(pendingOutbox, capturesQuery.data);

  const createColMutation = useMutation({
    mutationFn: (input: { name: string; emoji: string | null }) =>
      api.call(createCollection, { body: input }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["library", "facets"] });
      void queryClient.invalidateQueries({ queryKey: ["search"] });
    },
  });

  const deleteColMutation = useMutation({
    mutationFn: (id: string) => api.call(deleteCollection, { params: { id } }),
    onSuccess: (_data, deletedId) => {
      if (filters.collectionId === deletedId) {
        setFilters((prev) => ({ ...prev, collectionId: null }));
      }
      void queryClient.invalidateQueries({ queryKey: ["library", "facets"] });
      void queryClient.invalidateQueries({ queryKey: ["recipes", "list"] });
      void queryClient.invalidateQueries({ queryKey: ["search"] });
    },
  });

  const updateFilters = (patch: Partial<LibraryFilters>) =>
    setFilters((prev) => ({ ...prev, ...patch }));

  const resetFilters = () => setFilters(DEFAULT_LIBRARY_FILTERS);

  const items = useMemo<PhotoCardItem[]>(
    () =>
      flattenRecipePages(query.data?.pages).map((card) => ({
        ...card,
        image: card.imageAssetId === null ? null : api.assetImageSource(card.imageAssetId, "thumb"),
      })),
    [query.data, api],
  );

  const activeFilterCount = countActiveSheetFilters(filters);
  const isFiltered = hasAnyActiveFilter(filters);

  const captures = capturesQuery.data?.items ?? [];
  const readyDraft =
    draftsCount === 1 ? captures.find((item) => item.status === "draft_ready") : undefined;
  const activity = draftActivity(pendingOutbox, captures);
  const status = strings.library.draftActivity[activity];
  const draftInk = activity === "attention" ? tokens.estimatedText : tokens.oliveText;

  const collections = facets.data?.collections ?? [];
  const collectionsFailed = !facets.data && (facets.isError || facets.isPaused);
  const collectionsLoading = !facets.data && facets.isFetching;
  const cuisines = facets.data?.cuisines ?? [];
  const tags = facets.data?.tags ?? [];

  const networkError = query.failureReason ?? query.error;
  const offline = query.isPaused || (isApiError(networkError) && networkError.code === "NETWORK");
  const unavailable = offline && items.length === 0;
  const browse = isFiltered || items.length > 0 || Boolean(facets.data?.counts.all);
  const collection = collections.find((entry) => entry.id === filters.collectionId);
  const selection = [
    filters.sort !== "recent" ? strings.library.sorts[filters.sort] : null,
    filters.maxTime !== null ? `≤ ${strings.minutes(filters.maxTime)}` : null,
    filters.season ? strings.seasons[filters.season] : null,
    filters.cuisine,
    filters.minRating ? `${filters.minRating}★+` : null,
    filters.tagId
      ? (tags.find((tag) => tag.id === filters.tagId)?.name ?? strings.library.tag)
      : null,
  ].filter(Boolean);
  const toolbar = (
    <View
      style={[
        styles.toolbar,
        {
          paddingTop: insets.top + 12,
          paddingHorizontal: Math.max(insets.left, insets.right) + 18,
          backgroundColor: tokens.background,
        },
      ]}
    >
      <View style={styles.row}>
        <AppText variant="largeTitle" style={{ flex: 1 }}>
          {strings.library.title}
        </AppText>
        <GlassIconButton
          plain
          icon="cart"
          label={strings.tabs.shopping}
          onPress={() => router.push("/courses")}
        />
        {browse ? (
          <GlassIconButton
            plain
            icon="sliders"
            label={strings.library.filterSort}
            badgeCount={activeFilterCount}
            onPress={openFilters}
          />
        ) : null}
        <GlassIconButton
          plain
          icon="settings"
          label={strings.settings.title}
          onPress={() => router.push("/settings")}
        />
      </View>
    </View>
  );
  const header = (
    <View style={styles.headerBlock}>
      {browse ? (
        <Segments
          options={
            [
              { value: "all", label: strings.library.allCollections },
              { value: "favorites", label: strings.library.views.favorites },
              { value: "toCook", label: strings.library.views.toCook },
              { value: "recent", label: strings.library.views.recent },
            ] as const
          }
          selected={filters.view}
          onSelect={(view) =>
            updateFilters({ view, ...(view === "recent" ? { sort: "recent" } : {}) })
          }
        />
      ) : null}
      {!unavailable || filters.collectionId ? (
        <View style={[styles.row, { borderBottomColor: tokens.hairline }, styles.collectionBar]}>
          <Tactile
            style={styles.collection}
            disabled={collectionsLoading}
            accessibilityHint={
              collectionsFailed ? strings.library.retry : strings.library.manageCollections
            }
            onPress={() => {
              if (collectionsFailed) void facets.refetch();
              else setCollectionsOpen(true);
            }}
          >
            {collection?.emoji ? (
              <AppText>{collection.emoji}</AppText>
            ) : (
              <Icon name="folder" size={22} color={tokens.oliveText} />
            )}
            <AppText tone="olive" style={styles.link} numberOfLines={1}>
              {collectionsLoading
                ? strings.loading
                : collectionsFailed
                  ? strings.library.retryCollections
                  : (collection?.name ?? strings.library.collectionsModalTitle)}
            </AppText>
            {!collectionsLoading ? (
              <Icon
                name={collectionsFailed ? "rotateCcw" : "chevronDown"}
                size={16}
                color={tokens.oliveText}
              />
            ) : null}
          </Tactile>
          {filters.collectionId ? (
            <GlassIconButton
              plain
              icon="x"
              label={strings.library.leaveCollection}
              onPress={() => updateFilters({ collectionId: null })}
            />
          ) : facets.data && !activeFilterCount && browse ? (
            <AppText variant="secondary" tone="secondary">
              {strings.library.collectionCount(facets.data.counts[filters.view])}
            </AppText>
          ) : null}
          {browse ? (
            <GlassIconButton
              plain
              icon={compact ? "grid" : "list"}
              label={compact ? strings.library.grid : strings.library.list}
              onPress={() => chooseLayout(!compact)}
            />
          ) : null}
        </View>
      ) : null}
      {selection.length ? (
        <View style={styles.row}>
          <Tactile style={styles.collection} onPress={openFilters}>
            <Icon name="sliders" size={18} color={tokens.oliveText} />
            <AppText variant="secondary" tone="olive" style={styles.link}>
              {selection.join(" · ")}
            </AppText>
          </Tactile>
          <GlassIconButton plain icon="x" label={strings.library.clearAll} onPress={resetFilters} />
        </View>
      ) : null}
      {draftsCount > 0 && (activity === "attention" || activity === "ready" || !items.length) ? (
        <Tactile
          onPress={() =>
            readyDraft
              ? router.push({ pathname: "/capture/[id]", params: { id: readyDraft.id } })
              : router.navigate("/captures")
          }
          style={styles.drafts}
        >
          <Icon name="inbox" size={22} color={draftInk} />
          <AppText variant="secondary" numberOfLines={1} style={{ flex: 1, fontWeight: "600" }}>
            {readyDraft?.titleHint || strings.library.draftCount(draftsCount)}
          </AppText>
          <AppText variant="secondary" style={{ color: draftInk }}>
            {readyDraft ? strings.capture.actions.openReview : status}
          </AppText>
          <Icon name="chevronRight" size={17} color={draftInk} />
        </Tactile>
      ) : null}
      {offline && items.length > 0 ? (
        <Tactile style={styles.drafts} onPress={() => void refreshLibrary()}>
          <Icon name="cloudOff" size={22} color={tokens.textSecondary} />
          <AppText variant="secondary" tone="secondary" style={{ flex: 1 }}>
            {strings.library.stale}
          </AppText>
          <Icon name="rotateCcw" size={22} color={tokens.oliveText} />
        </Tactile>
      ) : null}
    </View>
  );

  const empty =
    query.isPending && !offline ? (
      browse ? (
        <Loading />
      ) : (
        <EmptyState title={strings.library.opening} body={strings.library.accessWhileLoading} />
      )
    ) : offline ? (
      <EmptyState
        title={strings.library.offline}
        body={isDurableOffline ? strings.library.offlineBody : strings.errors.NETWORK}
        action={
          <View style={styles.offlineActions}>
            {isDurableOffline ? (
              <Button
                icon="inbox"
                label={strings.library.importOffline}
                onPress={() => router.navigate("/add")}
              />
            ) : null}
            {isFiltered ? (
              <Button
                variant="tertiary"
                label={strings.library.resetFilters}
                onPress={resetFilters}
              />
            ) : null}
            <Button
              variant={isDurableOffline ? "tertiary" : "primary"}
              disabled={query.isFetching}
              label={query.isFetching ? strings.library.updating : strings.library.retry}
              onPress={() => void refreshLibrary()}
            />
          </View>
        }
      />
    ) : query.isError ? (
      <EmptyState
        title={strings.errors.generic}
        action={<Button label={strings.library.retry} onPress={() => void refreshLibrary()} />}
      />
    ) : isFiltered ? (
      <EmptyState
        icon="search"
        title={strings.library.filteredEmptyTitle}
        body={strings.library.filteredEmptyBody}
        action={<Button label={strings.library.resetFilters} onPress={resetFilters} />}
      />
    ) : (
      <EmptyState
        title={strings.library.emptyTitle}
        body={strings.library.emptyBody}
        action={
          <Button
            icon="plus"
            label={strings.library.addRecipe}
            onPress={() => router.navigate("/add")}
          />
        }
      />
    );

  return (
    <>
      {toolbar}
      <PhotoCardGrid
        items={items}
        compact={compact}
        header={header}
        onPressItem={(id) => router.push({ pathname: "/recipe/[id]", params: { id } })}
        onEndReached={() => {
          if (query.hasNextPage && !query.isFetching && !query.isError)
            void query.fetchNextPage({ cancelRefetch: false });
        }}
        onRefresh={() => {
          if (instanceId !== null) {
            void drainOutbox(api, instanceId)
              .then((res) => {
                if (res.sentIds.length > 0) {
                  void queryClient.invalidateQueries({ queryKey: ["captures"] });
                }
              })
              .catch(() => undefined);
          }
          return refreshLibrary();
        }}
        footer={
          items.length > 0 && query.isError && (!offline || query.isFetchNextPageError) ? (
            <View style={styles.headerBlock}>
              <AppText tone="secondary">{strings.library.stale}</AppText>
              <Button
                variant="secondary"
                label={strings.library.retry}
                onPress={() =>
                  query.isFetchNextPageError ? void query.fetchNextPage() : void query.refetch()
                }
              />
            </View>
          ) : query.hasNextPage && !offline ? (
            <Button
              variant="secondary"
              disabled={query.isFetching}
              label={strings.library.more}
              onPress={() => void query.fetchNextPage({ cancelRefetch: false })}
            />
          ) : null
        }
        loadingMore={query.isFetchingNextPage}
        empty={empty}
      />

      <FilterModal
        onSort={(sort) =>
          changeDraft({
            sort,
            view: draft?.filters.view === "recent" ? "all" : (draft?.filters.view ?? "all"),
          })
        }
        visible={draft !== null}
        filters={draft?.filters ?? filters}
        cuisines={cuisines}
        tags={tags}
        onChange={changeDraft}
        onClear={() => changeDraft(DEFAULT_LIBRARY_FILTERS)}
        onApply={() => {
          if (!draft) return;
          setFilters(draft.filters);
          chooseLayout(draft.compact);
        }}
        onClose={() => setDraft(null)}
      >
        <View style={{ gap: 10 }}>
          <AppText variant="secondary" tone="secondary" style={{ fontWeight: "700" }}>
            {strings.library.display}
          </AppText>
          <Segments
            selected={draft?.compact ? "list" : "grid"}
            options={
              [
                { value: "grid", label: strings.library.grid },
                { value: "list", label: strings.library.list },
              ] as const
            }
            onSelect={(value) =>
              setDraft((current) => (current ? { ...current, compact: value === "list" } : null))
            }
          />
        </View>
      </FilterModal>

      <ManageCollectionsModal
        visible={collectionsOpen}
        collections={collections}
        selected={filters.collectionId}
        onSelect={(collectionId) => {
          updateFilters({ collectionId });
          setCollectionsOpen(false);
        }}
        creating={createColMutation.isPending}
        failed={createColMutation.isError || deleteColMutation.isError}
        onCreate={(input, onSuccess) => {
          deleteColMutation.reset();
          createColMutation.mutate(input, { onSuccess });
        }}
        onDelete={(id) => {
          createColMutation.reset();
          deleteColMutation.mutate(id);
        }}
        onClose={() => setCollectionsOpen(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  toolbar: { width: "100%", maxWidth: 800, alignSelf: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 4 },
  headerBlock: { gap: 6 },
  offlineActions: { gap: 4 },
  collectionBar: { borderBottomWidth: StyleSheet.hairlineWidth },
  collection: { flex: 1, minHeight: 44, flexDirection: "row", alignItems: "center", gap: 7 },
  link: { fontWeight: "600", flexShrink: 1 },
  drafts: {
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 6,
  },
});
