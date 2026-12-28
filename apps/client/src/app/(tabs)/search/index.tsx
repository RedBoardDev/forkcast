import { globalSearch, type Pantry, type Season, searchPantry } from "@forkcast/core/contracts";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FilterModal } from "../../../features/library/modals";
import {
  countActiveSheetFilters,
  DEFAULT_LIBRARY_FILTERS,
  flattenRecipePages,
  hasAnyActiveFilter,
  type LibraryFilters,
  libraryFacetsOptions,
  recipeListOptions,
} from "../../../features/library/queries";
import { type DraftFood, describeCoverage } from "../../../features/search/fridge";
import { FridgeBanner } from "../../../features/search/fridge-banner";
import { FridgeEditor } from "../../../features/search/fridge-editor";
import {
  clearRecentSearches,
  pushRecentSearch,
  readRecentSearches,
} from "../../../features/search/recent-searches";
import { dietSuggestion, searchInput } from "../../../features/search/search-input";
import { isApiError } from "../../../lib/api/client";
import { useServerInfo } from "../../../lib/api/server-info";
import { useApi } from "../../../lib/api/session";
import { usePreferences } from "../../../lib/preferences";
import { strings } from "../../../lib/strings";
import {
  AppText,
  Button,
  EmptyState,
  FilterChip,
  GlassIconButton,
  Icon,
  Loading,
  PhotoCardGrid,
  type PhotoCardItem,
  Segments,
  Tactile,
  useTokens,
} from "../../../ui";

export default function SearchScreen() {
  const api = useApi();
  const canScan = useServerInfo().data?.capabilities?.recipeAi !== false;
  const insets = useSafeAreaInsets();
  const field = useRef<React.ComponentRef<typeof TextInput>>(null);
  const resume = useRef(false);
  const [focused, setFocused] = useState(false);
  const [more, setMore] = useState(false);
  const [allRecents, setAllRecents] = useState(false);
  const [showIdeas, setShowIdeas] = useState(false);

  const router = useRouter();
  const tokens = useTokens();

  const shouldFocus = useRef(true);
  const [fridgeOpen, setFridgeOpen] = useState(false);
  const [fridge, setFridge] = useState<{
    rows: DraftFood[];
    pantry: Pantry;
    readyOnly: boolean;
  } | null>(null);
  const pantry = fridge?.pantry ?? null;
  const readyOnly = fridge?.readyOnly ?? false;
  const setReadyOnly = (value: boolean) =>
    setFridge((current) => (current ? { ...current, readyOnly: value } : null));
  const preferredServings = usePreferences((s) => s.servings);
  const openFridge = () => {
    shouldFocus.current = false;
    Keyboard.dismiss();
    setFridgeOpen(true);
  };
  const [rawQuery, setRawQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [filters, setFilters] = useState(DEFAULT_LIBRARY_FILTERS);
  const [draft, setDraft] = useState<{
    filters: LibraryFilters;
    query: string;
    clearIngredient: boolean;
  } | null>(null);
  const changeDraft = (patch: Partial<LibraryFilters>) =>
    setDraft((current) =>
      current ? { ...current, filters: { ...current.filters, ...patch } } : null,
    );
  const update = (patch: Partial<LibraryFilters>) => setFilters((prev) => ({ ...prev, ...patch }));
  const restoreFocus = () => {
    if (!resume.current) return;
    resume.current = false;
    requestAnimationFrame(() => field.current?.focus());
  };
  const quickFavorite = filters.view === "favorites";
  const quickToCook = filters.view === "toCook";
  const { maxTime: quickMaxTime, minRating: quickMinRating, season: quickSeason } = filters;
  const [selectedIngredient, setSelectedIngredient] = useState<{ id: string; name: string } | null>(
    null,
  );
  const [recent, setRecent] = useState<string[]>(() => readRecentSearches());

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(rawQuery.trim()), 220);
    return () => clearTimeout(timer);
  }, [rawQuery]);

  useFocusEffect(
    useCallback(() => {
      setRecent(readRecentSearches());
      if (Platform.OS === "web") return;
      const frame = requestAnimationFrame(() => {
        if (shouldFocus.current && !field.current?.isFocused()) field.current?.focus();
      });
      return () => cancelAnimationFrame(frame);
    }, []),
  );
  const hasQuery =
    debouncedQuery !== "" ||
    hasAnyActiveFilter(filters) ||
    selectedIngredient !== null ||
    pantry !== null;
  const waiting = rawQuery.trim() !== debouncedQuery;
  const facets = useQuery(libraryFacetsOptions(api));
  const input = searchInput({ ...filters, q: debouncedQuery }, selectedIngredient?.id);
  const searchQuery = useQuery({
    queryKey: ["search", pantry ? "pantry" : "global", api.baseUrl, input, pantry, readyOnly],
    ...(pantry ? { gcTime: 0 } : {}),
    queryFn: async () =>
      pantry
        ? searchPantry.response.parse(
            await api.call(searchPantry, { body: { ...input, pantry, readyOnly } }),
          )
        : { ...(await api.call(globalSearch, { query: input })), coverage: undefined },
    enabled: hasQuery,
  });

  const data = searchQuery.data;
  const latest = useInfiniteQuery({ ...recipeListOptions(api), enabled: !hasQuery && !waiting });
  const recentPage = latest.data?.pages[0];

  const items = useMemo<PhotoCardItem[]>(
    () =>
      flattenRecipePages(
        hasQuery
          ? data === undefined
            ? undefined
            : [
                {
                  items: data.recipes.map((recipe) =>
                    pantry?.servings && recipe.servings !== null
                      ? { ...recipe, servings: pantry.servings }
                      : recipe,
                  ),
                  nextCursor: null,
                },
              ]
          : recentPage
            ? [{ items: recentPage.items.slice(0, 6), nextCursor: null }]
            : undefined,
      ).map((card) => ({
        ...card,
        annotation: data?.coverage?.[card.id]
          ? describeCoverage(data.coverage[card.id] ?? [])
          : undefined,
        image: card.imageAssetId === null ? null : api.assetImageSource(card.imageAssetId, "thumb"),
      })),
    [data, api, recentPage, hasQuery, pantry],
  );

  const intent = data?.parsedIntent;
  const interpretation = intent
    ? [
        ...intent.includeIngredients.map((entry) => entry.label),
        ...intent.excludeIngredients.map((entry) => strings.search.excludePrefix(entry.label)),
        ...intent.dietFlags.map((diet) => strings.search.diets[diet]),
        intent.maxTotalMin !== null ? `≤ ${strings.minutes(intent.maxTotalMin)}` : null,
        ...intent.vibes.map((vibe) => strings.search.vibes[vibe]),
        ...intent.courses.map((course) => strings.search.courses[course]),
        ...intent.seasons.map((season) => strings.seasons[season]),
      ]
        .filter(Boolean)
        .join(" · ")
    : "";
  const result = hasQuery ? searchQuery : latest;
  const offline =
    result.isPaused ||
    (isApiError(result.failureReason) && result.failureReason.code === "NETWORK");
  const failed = offline || result.isError;

  const commitQuery = (text: string) => {
    const trimmed = text.trim();
    if (trimmed === "") return;
    setRawQuery(trimmed);
    setDebouncedQuery(trimmed);
    setRecent(pushRecentSearch(trimmed));
  };

  const resetAll = () => {
    setRawQuery("");
    setDebouncedQuery("");
    setFilters(DEFAULT_LIBRARY_FILTERS);
    setSelectedIngredient(null);
  };

  const veggie = dietSuggestion(rawQuery, strings.search.diets.vegetarian);
  const quickFilters = [
    {
      label: strings.search.quickUnder30,
      icon: "clock",
      selected: quickMaxTime === 30,
      onPress: () => update({ maxTime: quickMaxTime === 30 ? null : 30 }),
    },
    {
      label: strings.search.quickFavorites,
      icon: "heart",
      selected: quickFavorite,
      onPress: () => update({ view: quickFavorite ? "all" : "favorites" }),
    },
    {
      label: strings.search.diets.vegetarian,
      icon: "leaf",
      selected: veggie.active,
      onPress: () => {
        setRawQuery(veggie.next);
        setDebouncedQuery(veggie.next);
      },
    },
    {
      label: strings.search.quickToCook,
      icon: "bookmark",
      selected: quickToCook,
      onPress: () => update({ view: quickToCook ? "all" : "toCook" }),
    },
    {
      label: strings.search.quickRated,
      icon: "star",
      selected: quickMinRating === 4,
      onPress: () => update({ minRating: quickMinRating === 4 ? null : 4 }),
    },
  ] as const;
  const activeFilters = [
    filters.collectionId
      ? {
          id: "collection",
          label:
            facets.data?.collections.find((c) => c.id === filters.collectionId)?.name ??
            strings.library.collectionsModalTitle,
          clear: () => update({ collectionId: null }),
        }
      : null,
    filters.tagId
      ? {
          id: "tag",
          label: facets.data?.tags.find((t) => t.id === filters.tagId)?.name ?? strings.library.tag,
          clear: () => update({ tagId: null }),
        }
      : null,
    filters.cuisine
      ? { id: "cuisine", label: filters.cuisine, clear: () => update({ cuisine: null }) }
      : null,
    quickSeason
      ? { id: "season", label: strings.seasons[quickSeason], clear: () => update({ season: null }) }
      : null,
    quickMaxTime !== null && quickMaxTime !== 30
      ? {
          id: "duration",
          label: `≤ ${strings.minutes(quickMaxTime)}`,
          clear: () => update({ maxTime: null }),
        }
      : null,
    quickMinRating !== null && quickMinRating !== 4
      ? {
          id: "rating",
          label: `${quickMinRating}★+`,
          clear: () => update({ minRating: null }),
        }
      : null,
    selectedIngredient
      ? {
          id: "ingredient",
          label: selectedIngredient.name,
          clear: () => setSelectedIngredient(null),
        }
      : null,
    ...quickFilters
      .filter((entry) => entry.selected)
      .map((entry) => ({ id: entry.icon, label: entry.label, clear: entry.onPress })),
  ].filter((entry) => entry !== null);
  const quickStrip =
    activeFilters.length || !rawQuery ? (
      <ScrollView
        keyboardShouldPersistTaps="handled"
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.strip}
      >
        {activeFilters.length > 1 ? (
          <Button
            label={pantry ? "Effacer les filtres" : strings.library.clearAll}
            variant="tertiary"
            onPress={resetAll}
          />
        ) : null}
        {activeFilters.map(({ id, label, clear }) => (
          <FilterChip key={id} label={label} selected icon="x" onPress={clear} />
        ))}
        {!rawQuery
          ? quickFilters
              .filter((entry) => !entry.selected)
              .map((entry) => (
                <Tactile key={entry.label} style={styles.shortcut} onPress={entry.onPress}>
                  <Icon name={entry.icon} size={19} color={tokens.oliveText} />
                  <AppText variant="secondary" style={styles.bold}>
                    {entry.label}
                  </AppText>
                </Tactile>
              ))
          : null}
      </ScrollView>
    ) : null;

  const inlineSearchBox = (
    <View
      style={[
        styles.searchField,
        { backgroundColor: tokens.card, borderColor: focused ? tokens.oliveText : tokens.hairline },
      ]}
    >
      <Icon name="search" size={18} color={tokens.textSecondary} />
      <TextInput
        ref={field}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        submitBehavior="blurAndSubmit"
        autoCorrect={false}
        value={rawQuery}
        accessibilityLabel={strings.search.title}
        maxLength={300}
        onChangeText={(q) => {
          shouldFocus.current = q.trim() === "";
          setMore(false);
          setRawQuery(q);
          if (!q.trim()) setDebouncedQuery("");
        }}
        onSubmitEditing={() => commitQuery(rawQuery)}
        placeholder={strings.search.placeholder}
        placeholderTextColor={tokens.textSecondary}
        returnKeyType="search"
        style={[styles.searchInput, { color: tokens.text }]}
      />
      {rawQuery !== "" ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={strings.search.clearRecent}
          style={styles.clear}
          onPress={() => {
            field.current?.focus();
            setRawQuery("");
            setDebouncedQuery("");
          }}
        >
          <Icon name="x" size={16} color={tokens.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );

  const idle = (
    <>
      <FridgeBanner
        canScan={canScan}
        pantry={null}
        onEdit={openFridge}
        onClear={() => setFridge(null)}
      />
      {recent.length > 0 ? (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <AppText variant="section" style={{ flex: 1 }}>
              {strings.search.recentTitle}
            </AppText>
            <Button
              variant="tertiary"
              label={strings.search.clearRecent}
              onPress={() => {
                clearRecentSearches();
                setRecent([]);
              }}
            />
          </View>
          {(allRecents ? recent : recent.slice(0, 3)).map((term) => (
            <Tactile
              key={term}
              style={[styles.match, { borderBottomColor: tokens.hairline }]}
              onPress={() => commitQuery(term)}
            >
              <Icon name="clock" size={20} color={tokens.textSecondary} />
              <AppText numberOfLines={1} style={{ flex: 1 }}>
                {term}
              </AppText>
              <Icon name="chevronRight" size={17} color={tokens.textSecondary} />
            </Tactile>
          ))}
          {!allRecents && recent.length > 3 ? (
            <Button
              variant="tertiary"
              label={strings.search.allRecent}
              onPress={() => setAllRecents(true)}
            />
          ) : null}
        </View>
      ) : null}
      {!failed && !latest.isLoading ? (
        <View>
          <Tactile
            style={styles.shortcut}
            accessibilityState={{ expanded: showIdeas }}
            onPress={() => setShowIdeas(!showIdeas)}
          >
            <Icon name="sparkles" size={18} color={tokens.oliveText} />
            <AppText variant="secondary" tone="olive">
              {strings.search.naturalHintTitle}
            </AppText>
            <Icon
              name={showIdeas ? "chevronUp" : "chevronDown"}
              size={18}
              color={tokens.oliveText}
            />
          </Tactile>
          {showIdeas
            ? strings.search.naturalExamples.map((example) => (
                <Tactile
                  key={example}
                  style={[styles.match, { borderBottomColor: tokens.hairline }]}
                  onPress={() => commitQuery(example)}
                >
                  <Icon name="search" color={tokens.textSecondary} size={19} />
                  <AppText style={{ flex: 1 }}>{example}</AppText>
                </Tactile>
              ))
            : null}
        </View>
      ) : null}
      {items.length > 0 ? (
        <AppText variant="section">{strings.search.recentRecipes}</AppText>
      ) : null}
    </>
  );

  const matchedIngredients = data?.ingredients ?? [];
  const matchedCollections = data?.collections ?? [];
  const matchedTags = data?.tags ?? [];
  const extraMatches =
    matchedIngredients.length + matchedTags.length + Math.max(0, matchedCollections.length - 2);

  const resultsHeader = (
    <View style={styles.resultsHeader}>
      {pantry ? (
        <>
          <FridgeBanner
            canScan={canScan}
            pantry={pantry}
            onEdit={openFridge}
            onClear={() => setFridge(null)}
          />
          <Segments
            options={
              [
                { value: "all", label: "Toutes les idées" },
                { value: "ready", label: "Sans courses" },
              ] as const
            }
            selected={readyOnly ? "ready" : "all"}
            onSelect={(mode) => setReadyOnly(mode === "ready")}
          />
        </>
      ) : (
        <Button
          icon={canScan ? "camera" : "edit"}
          variant="secondary"
          label="Avec les aliments du frigo"
          onPress={openFridge}
        />
      )}
      {pantry ? (
        <AppText variant="caption" tone="secondary">
          {strings.search.fridgeHint}
        </AppText>
      ) : null}
      {interpretation ? (
        <AppText variant="secondary" tone="secondary">
          {interpretation}
        </AppText>
      ) : null}
      {(more ? matchedCollections : matchedCollections.slice(0, 2)).map((collection) => (
        <Tactile
          key={collection.id}
          style={[styles.match, { borderBottomColor: tokens.hairline }]}
          accessibilityLabel={[
            strings.search.collectionsSection,
            collection.name,
            strings.library.collectionCount(collection.recipeCount),
          ].join(", ")}
          onPress={() => {
            Keyboard.dismiss();
            router.navigate({
              pathname: "/(tabs)/(library)",
              params: { collectionId: collection.id },
            });
          }}
        >
          <Icon name="folder" size={22} color={tokens.oliveText} />
          <AppText style={{ flex: 1, fontWeight: "600" }}>{collection.name}</AppText>
          <AppText variant="secondary" tone="secondary">
            {collection.recipeCount}
          </AppText>
          <Icon name="chevronRight" size={18} color={tokens.textSecondary} />
        </Tactile>
      ))}
      {extraMatches > 0 ? (
        <Tactile
          style={styles.shortcut}
          onPress={() => setMore(!more)}
          accessibilityState={{ expanded: more }}
        >
          <Icon name={more ? "chevronUp" : "chevronDown"} size={19} color={tokens.oliveText} />
          <AppText variant="secondary" tone="olive">
            {strings.search.matches(extraMatches)}
          </AppText>
        </Tactile>
      ) : null}
      {more && matchedIngredients.length > 0 ? (
        <View style={styles.section}>
          <AppText variant="caption" tone="secondary" style={styles.bold}>
            {strings.search.ingredientsSection}
          </AppText>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.strip}
          >
            {matchedIngredients.map((ing) => (
              <FilterChip
                key={ing.id}
                label={ing.name}
                count={ing.recipeCount}
                selected={selectedIngredient?.id === ing.id}
                onPress={() =>
                  setSelectedIngredient(
                    selectedIngredient?.id === ing.id ? null : { id: ing.id, name: ing.name },
                  )
                }
              />
            ))}
          </ScrollView>
        </View>
      ) : null}

      {more && matchedTags.length > 0 ? (
        <View style={styles.section}>
          <AppText variant="caption" tone="secondary" style={styles.bold}>
            {strings.search.tagsSection}
          </AppText>
          <View style={styles.chipsWrap}>
            {matchedTags.map((tag) => {
              const label =
                tag.kind === "season" && tag.name in strings.seasons
                  ? strings.seasons[tag.name as Season]
                  : tag.name;
              return (
                <FilterChip
                  key={tag.id}
                  label={label}
                  count={tag.recipeCount}
                  onPress={() =>
                    router.navigate({
                      pathname: "/(tabs)/(library)",
                      params: { tagId: tag.id },
                    })
                  }
                />
              );
            })}
          </View>
        </View>
      ) : null}

      {items.length > 0 ? (
        <View style={styles.sectionHeader}>
          <AppText variant="secondary" tone="secondary" style={styles.bold}>
            {strings.search.resultCount(items.length)}
          </AppText>
          {searchQuery.isFetching ? (
            <AppText variant="caption" tone="olive">
              {strings.library.updating}
            </AppText>
          ) : null}
        </View>
      ) : null}
    </View>
  );

  return (
    <>
      <View
        style={[
          styles.top,
          {
            paddingTop: insets.top + 10,
            paddingLeft: insets.left + 16,
            paddingRight: insets.right + 16,
          },
        ]}
        onPointerDown={() => {
          resume.current = field.current?.isFocused() ?? false;
        }}
      >
        <View style={styles.searchRow}>
          {inlineSearchBox}
          {focused && Platform.OS === "ios" ? (
            <GlassIconButton
              plain
              icon="chevronDown"
              label={strings.search.hideKeyboard}
              onPress={() => Keyboard.dismiss()}
            />
          ) : null}
          <GlassIconButton
            plain
            icon="sliders"
            label={strings.library.filterTitle}
            badgeCount={countActiveSheetFilters(filters) + Number(filters.collectionId !== null)}
            onPress={() => {
              if (field.current?.isFocused()) resume.current = true;
              Keyboard.dismiss();
              setDraft({ filters, query: rawQuery, clearIngredient: false });
            }}
          />
        </View>
        {quickStrip ? <View onPointerUp={restoreFocus}>{quickStrip}</View> : null}
      </View>
      {fridgeOpen ? (
        <FridgeEditor
          canScan={canScan}
          initial={fridge?.rows ?? []}
          servings={fridge ? fridge.pantry.servings : preferredServings}
          onClose={() => setFridgeOpen(false)}
          onApply={(rows, pantry) => {
            setFridge({ rows, pantry, readyOnly });
            setFridgeOpen(false);
            setMore(false);
          }}
        />
      ) : null}
      <FilterModal
        visible={draft !== null}
        afterClose={restoreFocus}
        filters={draft?.filters ?? filters}
        cuisines={facets.data?.cuisines ?? []}
        tags={facets.data?.tags ?? []}
        onChange={changeDraft}
        onClear={() =>
          setDraft({ filters: DEFAULT_LIBRARY_FILTERS, query: rawQuery, clearIngredient: true })
        }
        onApply={() => {
          if (!draft) return;
          setFilters(draft.filters);
          if (draft.clearIngredient) setSelectedIngredient(null);
          setRawQuery(draft.query);
          setDebouncedQuery(draft.query.trim());
          resume.current = false;
        }}
        onClose={() => setDraft(null)}
      >
        <Segments
          options={
            [
              { value: "all", label: strings.library.allCollections },
              { value: "favorites", label: strings.library.views.favorites },
              { value: "toCook", label: strings.library.views.toCook },
            ] as const
          }
          selected={draft?.filters.view ?? filters.view}
          onSelect={(view) => changeDraft({ view })}
        />
        <AppText variant="secondary" tone="secondary" style={styles.bold}>
          {strings.search.diet}
        </AppText>
        <View style={styles.chipsWrap}>
          {Object.values(strings.search.diets).map((label) => {
            const { active, next } = dietSuggestion(draft?.query ?? rawQuery, label);
            if (!active && next.length > 300) return null;
            return (
              <FilterChip
                key={label}
                label={label}
                selected={active}
                icon={active ? "check" : "plus"}
                onPress={() => {
                  setDraft((current) => (current ? { ...current, query: next } : null));
                }}
              />
            );
          })}
        </View>
        {facets.data?.collections.length ? (
          <>
            <AppText variant="secondary" tone="secondary" style={styles.bold}>
              {strings.search.collectionsSection}
            </AppText>
            <View style={styles.chipsWrap}>
              {facets.data.collections.map((c) => (
                <FilterChip
                  key={c.id}
                  label={c.name}
                  emoji={c.emoji}
                  selected={draft?.filters.collectionId === c.id}
                  onPress={() =>
                    changeDraft({
                      collectionId: draft?.filters.collectionId === c.id ? null : c.id,
                    })
                  }
                />
              ))}
            </View>
          </>
        ) : null}
      </FilterModal>
      <PhotoCardGrid
        key={pantry ? "pantry" : "global"}
        compact
        items={!waiting ? items : []}
        header={
          <View style={styles.resultsHeader}>
            {waiting ? null : hasQuery ? resultsHeader : idle}
            {failed && !waiting && items.length > 0 ? (
              <AppText tone="secondary" variant="secondary">
                {strings.library.stale}
              </AppText>
            ) : null}
          </View>
        }
        onPressItem={(id) => {
          Keyboard.dismiss();
          shouldFocus.current = false;
          if (debouncedQuery !== "") setRecent(pushRecentSearch(debouncedQuery));
          router.push({
            pathname: "/recipe/[id]",
            params: {
              id,
              ...(pantry ? { pantryServings: String(pantry.servings ?? "recipe") } : {}),
            },
          });
        }}
        onRefresh={() =>
          hasQuery ? searchQuery.refetch() : Promise.all([latest.refetch(), facets.refetch()])
        }
        empty={
          waiting || (result.isLoading && !offline) ? (
            <Loading />
          ) : failed ? (
            <EmptyState
              icon={offline ? "cloudOff" : "alertCircle"}
              title={offline ? strings.library.offline : strings.errors.generic}
              action={
                <Button
                  label={strings.library.retry}
                  disabled={result.isFetching}
                  onPress={() => void result.refetch()}
                />
              }
            />
          ) : pantry && readyOnly ? (
            <EmptyState
              icon="search"
              title="Il reste des ingrédients à vérifier"
              body="Aucune recette ne réunit tous les ingrédients dans les quantités indiquées. Vous pouvez aussi voir les recettes à compléter."
              action={<Button label="Voir toutes les idées" onPress={() => setReadyOnly(false)} />}
            />
          ) : pantry ? (
            <EmptyState
              icon="search"
              title="Aucune recette compatible"
              body="Essayez avec un autre aliment ou retirez un filtre."
              action={<Button label="Modifier mon frigo" onPress={openFridge} />}
            />
          ) : !hasQuery ? (
            <EmptyState
              title={strings.search.emptyTitle}
              body={strings.search.emptyBody}
              action={
                <Button
                  icon="plus"
                  label={strings.library.addRecipe}
                  onPress={() => router.navigate("/add")}
                />
              }
            />
          ) : (
            <EmptyState
              icon="search"
              title={
                debouncedQuery === ""
                  ? strings.library.filteredEmptyTitle
                  : strings.search.noResultsTitle(debouncedQuery)
              }
              body={strings.search.noResultsBody}
              action={<Button label={strings.library.resetFilters} onPress={resetAll} />}
            />
          )
        }
      />
    </>
  );
}

const styles = StyleSheet.create({
  top: {
    width: "100%",
    maxWidth: 800,
    alignSelf: "center",
    paddingHorizontal: 16,
    gap: 2,
    paddingBottom: 4,
  },
  match: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  shortcut: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 5,
  },
  searchRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  clear: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  resultsHeader: { gap: 12 },
  searchField: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 50,
    borderRadius: 24,
    paddingLeft: 14,
    borderWidth: 1,
  },
  searchInput: { outlineWidth: 0, flex: 1, minWidth: 0, minHeight: 48, fontSize: 17 },
  strip: { gap: 8, paddingVertical: 2 },
  section: { gap: 2 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  chipsWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  bold: { fontWeight: "700" },
});
