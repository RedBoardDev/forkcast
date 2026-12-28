import {
  createCookLog,
  createTag,
  deleteRecipe,
  isSafeHttpUrl,
  patchRecipeFlags,
  RECIPE_ORIGINS,
  type Season,
  setRecipeCollections,
  setRecipeTags,
} from "@forkcast/core/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import * as Linking from "expo-linking";
import { useLocalSearchParams, useRouter } from "expo-router";
import { type ComponentRef, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCookingStore } from "../../features/cooking/store";
import { changeTimers } from "../../features/cooking/timers";
import {
  cookLogsOptions,
  libraryFacetsOptions,
  PLACEHOLDER_COUNT,
  placeholderIndex,
} from "../../features/library/queries";
import {
  buildIngredientGroups,
  defaultServings,
  formatYieldLabel,
  MIN_SERVINGS,
  maxServingsFor,
  recipeOptions,
  sourceLine,
  stepTimers,
  timePills,
  unitsOptions,
} from "../../features/recipe/display";
import { IngredientRow } from "../../features/recipe/ingredient-row";
import {
  CollectionsPickerModal,
  LogCookModal,
  TagsPickerModal,
} from "../../features/recipe/modals";
import { Provenance } from "../../features/recipe/provenance";
import { RecipeCostButton } from "../../features/shopping/recipe-button";
import { isApiError } from "../../lib/api/client";
import { useApi } from "../../lib/api/session";
import { usePreferences } from "../../lib/preferences";
import { strings } from "../../lib/strings";
import {
  AppText,
  Button,
  Centered,
  EmptyState,
  GlassIconButton,
  Icon,
  type IconName,
  ListGroupBox,
  ListRow,
  Loading,
  radii,
  Segments,
  ServingsStepper,
  Tactile,
  TimePill,
  useTokens,
} from "../../ui";
import { CoverArt } from "../../ui/cover-art";
import { feedback } from "../../ui/feedback";
import { ImageViewer } from "../../ui/image-viewer";

const pillIcons: Record<"prep" | "cook" | "total", IconName> = {
  prep: "timer",
  cook: "flame",
  total: "clock",
};

const formatDateShort = (iso: string): string => {
  try {
    return new Date(iso).toLocaleDateString("fr-FR", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return iso.slice(0, 10);
  }
};

export default function RecipeScreen() {
  const { id, pantryServings } = useLocalSearchParams<{ id: string; pantryServings?: string }>();
  const insets = useSafeAreaInsets();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const tabsY = useRef(0);
  const [section, setSection] = useState<"ingredients" | "steps" | "notes">("ingredients");
  const api = useApi();
  const back = () => (router.canGoBack() ? router.back() : router.replace("/"));
  const sessionKeys = useCookingStore((state) =>
    state.recipeId === id ? state.checkedKeys : null,
  );
  const resumedServings = useCookingStore((state) =>
    state.recipeId === id ? state.servings : null,
  );
  const router = useRouter();
  const tokens = useTokens();
  const queryClient = useQueryClient();

  const recipe = useQuery(recipeOptions(api, id));
  const units = useQuery(unitsOptions(api));
  const facets = useQuery(libraryFacetsOptions(api));
  const cookLogs = useQuery(cookLogsOptions(api, id));

  const [wanted, setWanted] = useState<number | null>(() => {
    const n = Number(pantryServings);
    return Number.isInteger(n) && n >= 1 && n <= 24 && resumedServings === null ? n : null;
  });
  const [prepKeys, setCheckedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const checkedKeys = sessionKeys === null ? prepKeys : new Set(sessionKeys);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [failedHeroAssetId, setFailedHeroAssetId] = useState<string | null>(null);
  const [viewer, setViewer] = useState(false);
  const [showDescription, setShowDescription] = useState(false);
  const resumeStep = useCookingStore((state) => (state.recipeId === id ? state.step : null));
  const [collectionsOpen, setCollectionsOpen] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = (message: string) => {
    if (toastTimerRef.current !== null) clearTimeout(toastTimerRef.current);
    setToastMessage(message);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 3200);
  };

  useEffect(
    () => () => {
      if (toastTimerRef.current !== null) clearTimeout(toastTimerRef.current);
    },
    [],
  );

  const invalidateRecipe = () => {
    void queryClient.invalidateQueries({ queryKey: ["recipes", "list"] });
    void queryClient.invalidateQueries({ queryKey: ["library", "facets"] });
    void queryClient.invalidateQueries({ queryKey: ["search"] });
    return queryClient.invalidateQueries({ queryKey: ["recipes", "detail", api.baseUrl, id] });
  };
  const mutationFailed = () => showToast(strings.errors.generic);

  const flagsMutation = useMutation({
    onError: mutationFailed,
    mutationFn: (body: { isFavorite?: boolean; toCook?: boolean; rating?: number | null }) =>
      api.call(patchRecipeFlags, { params: { id }, body }),
    onSuccess: invalidateRecipe,
  });

  const setCollectionsMutation = useMutation({
    onError: mutationFailed,
    mutationFn: (collectionIds: string[]) =>
      api.call(setRecipeCollections, { params: { id }, body: { collectionIds } }),
    onSuccess: invalidateRecipe,
  });

  const setTagsMutation = useMutation({
    onError: mutationFailed,
    mutationFn: (tagIds: string[]) => api.call(setRecipeTags, { params: { id }, body: { tagIds } }),
    onSuccess: invalidateRecipe,
  });

  const createTagMutation = useMutation({
    onError: mutationFailed,
    mutationFn: (name: string) => api.call(createTag, { body: { name } }),
    onSuccess: (created) => {
      const currentIds = recipe.data?.tags.map((t) => t.id) ?? [];
      setTagsMutation.mutate([...currentIds, created.id]);
    },
  });

  const logCookMutation = useMutation({
    onError: mutationFailed,
    mutationFn: (body: { rating: number | null; note: string | null; servings: number | null }) =>
      api.call(createCookLog, { params: { id }, body }),
    onSuccess: () => {
      setLogOpen(false);
      void invalidateRecipe();
      void queryClient.invalidateQueries({ queryKey: ["recipes", "cook-logs", api.baseUrl, id] });
    },
  });

  const deleteMutation = useMutation({
    onError: mutationFailed,
    mutationFn: () => api.call(deleteRecipe, { params: { id } }),
    onSuccess: () => {
      void invalidateRecipe();
      back();
    },
  });

  const data = recipe.data;
  const heroAssetId = data?.imageAssetId ?? null;
  const heroImageError = heroAssetId !== null && failedHeroAssetId === heroAssetId;

  const base = data === undefined ? null : defaultServings(data);
  const preferredServings = usePreferences((s) => s.servings);
  const servings =
    base === null
      ? null
      : (wanted ??
        resumedServings ??
        (pantryServings === "recipe" ? base : preferredServings) ??
        base);
  const adjusted = base !== null && servings !== null && servings !== base;

  const groups = useMemo(
    () =>
      data === undefined ? [] : buildIngredientGroups(data, servings, units.data ?? new Map()),
    [data, servings, units.data],
  );

  const hasUnquantified = useMemo(
    () => groups.some((group) => group.rows.some((row) => row.quantity === null)),
    [groups],
  );

  const offline =
    recipe.isPaused ||
    (isApiError(recipe.failureReason) && recipe.failureReason.code === "NETWORK");
  if (recipe.isPending && !offline) return <Loading />;
  if (data === undefined) {
    return (
      <Centered>
        <EmptyState
          icon={offline ? "cloudOff" : "alertCircle"}
          title={offline ? strings.library.offline : strings.errors.generic}
          body={offline ? strings.recipe.offline : strings.capture.review.loadErrorBody}
          action={
            <>
              <Button
                label={strings.library.retry}
                disabled={recipe.isFetching}
                onPress={() => void recipe.refetch()}
              />
              <Button label={strings.capture.actions.back} variant="tertiary" onPress={back} />
            </>
          }
        />
      </Centered>
    );
  }

  const source = sourceLine(data.source);
  const yieldText = formatYieldLabel(data.yieldLabel);
  const hasHero = data.imageAssetId !== null && !heroImageError;
  const times = timePills(data.times);
  const metadata = [
    data.cuisine,
    ...data.tags
      .filter((tag) => tag.kind === "season")
      .map((tag) => strings.seasons[tag.name as Season] ?? tag.name),
    data.origin === RECIPE_ORIGINS.AI_GENERATED ? strings.recipe.aiGeneratedBadge : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const description = data.description?.trim();
  const longDescription =
    description && (description.length > 130 || description.split("\n").length > 3);
  const editing = (target: "basics" | "ingredients" | "steps") =>
    router.push({ pathname: "/recipe/[id]/edit", params: { id, section: target } });
  const rows = groups.flatMap((g) => g.rows);
  const prepared = rows.filter((row) => checkedKeys.has(row.key)).length;
  const toggleChecked = (key: string) => {
    if (sessionKeys !== null) {
      useCookingStore.getState().toggleChecked(key);
      return;
    }
    setCheckedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleOpenSourceUrl = async (rawUrl: string) => {
    if (!isSafeHttpUrl(rawUrl)) {
      showToast(strings.recipe.openSourceError);
      return;
    }
    try {
      await Linking.openURL(rawUrl);
    } catch {
      showToast(strings.recipe.openSourceError);
    }
  };

  const handleShare = () => {
    const sections: string[] = [data.title];
    if (data.description !== null && data.description.trim() !== "") {
      sections.push(data.description.trim());
    }
    const ingredientLines = groups.flatMap((group) => {
      const header = group.title ? [`${group.title}:`] : [];
      const rows = group.rows.map((r) => {
        const suffix = [r.note, r.optional ? strings.recipe.optional : null]
          .filter(Boolean)
          .join(" · ");
        return `- ${r.quantity ? `${r.quantity} ` : ""}${r.name}${suffix ? ` (${suffix})` : ""}`;
      });
      return [...header, ...rows];
    });
    if (ingredientLines.length > 0) {
      sections.push(`${strings.recipe.shareIngredientsHeading}\n${ingredientLines.join("\n")}`);
    }
    if (data.steps.length > 0) {
      const stepLines = data.steps.map((step, index) => {
        const heading = step.sectionTitle?.trim() ? `[${step.sectionTitle.trim()}] ` : "";
        return `${index + 1}. ${heading}${step.text}`;
      });
      sections.push(`${strings.recipe.shareStepsHeading}\n${stepLines.join("\n")}`);
    }
    if (data.source.url !== null && isSafeHttpUrl(data.source.url)) {
      sections.push(strings.recipe.shareSourceLabel(data.source.url));
    }
    void Promise.resolve()
      .then(() =>
        Share.share({
          title: data.title,
          message: sections.join("\n\n"),
        }),
      )
      .catch(() => showToast(strings.recipe.shareError));
  };

  const handleDelete = () => {
    if (Platform.OS === "web") {
      const ok =
        typeof globalThis.confirm === "function"
          ? globalThis.confirm(
              `${strings.recipe.deleteConfirmTitle}\n${strings.recipe.deleteConfirmBody}`,
            )
          : true;
      if (ok) deleteMutation.mutate();
      return;
    }
    Alert.alert(strings.recipe.deleteConfirmTitle, strings.recipe.deleteConfirmBody, [
      { text: strings.library.cancel, style: "cancel" },
      {
        text: strings.library.delete,
        style: "destructive",
        onPress: () => deleteMutation.mutate(),
      },
    ]);
  };

  const selectedCollectionIds = new Set(data.collections.map((c) => c.id));
  const selectedTagIds = new Set(data.tags.map((t) => t.id));

  const toggleCollection = (collectionId: string) => {
    const next = new Set(selectedCollectionIds);
    if (next.has(collectionId)) next.delete(collectionId);
    else next.add(collectionId);
    setCollectionsMutation.mutate([...next]);
  };

  const toggleTag = (tagId: string) => {
    const next = new Set(selectedTagIds);
    if (next.has(tagId)) next.delete(tagId);
    else next.add(tagId);
    setTagsMutation.mutate([...next]);
  };

  const startCooking = (startStep?: number, autoTimerSec?: number) => {
    if (data.steps.length === 0) {
      showToast(strings.cooking.noSteps);
      return;
    }
    const open = () => {
      changeTimers(data.title, (state) =>
        state.startSession(data.id, servings, startStep, [...prepKeys]),
      );
      setCheckedKeys(new Set());
      router.push({
        pathname: "/cook/[id]",
        params: {
          id: data.id,
          ...(servings === null ? {} : { servings: String(servings) }),
          ...(startStep === undefined ? {} : { step: String(startStep) }),
          ...(autoTimerSec === undefined ? {} : { timerSec: String(autoTimerSec) }),
        },
      });
    };
    const session = useCookingStore.getState();
    if (
      session.recipeId === data.id ||
      !session.timers.some(
        (timer) => timer.status === "paused" || (timer.endsAtMs ?? 0) > Date.now(),
      )
    ) {
      open();
      return;
    }
    const { switchTitle, switchBody, switchConfirm } = strings.cooking;
    if (Platform.OS === "web") {
      if (globalThis.confirm?.([switchTitle, switchBody].join("\n"))) open();
    } else {
      Alert.alert(switchTitle, switchBody, [
        { text: strings.library.cancel, style: "cancel" },
        { text: switchConfirm, onPress: open },
      ]);
    }
  };

  return (
    <View
      style={[
        styles.screen,
        {
          backgroundColor: tokens.background,
          paddingTop: insets.top,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}
    >
      {viewer && data.imageAssetId !== null ? (
        <ImageViewer
          source={api.assetImageSource(data.imageAssetId)}
          label={data.title}
          thumbhash={data.imageThumbhash}
          onClose={() => setViewer(false)}
        />
      ) : null}
      <View style={styles.toolbarRow}>
        <GlassIconButton
          plain
          icon="chevronLeft"
          label={strings.capture.actions.back}
          onPress={back}
        />
        <View style={{ flex: 1 }} pointerEvents="none" />
        <GlassIconButton
          plain
          disabled={flagsMutation.isPending}
          icon={data.toCook ? "bookmarkFilled" : "bookmark"}
          color={data.toCook ? tokens.oliveText : tokens.text}
          activeBg={data.toCook ? tokens.oliveTint : undefined}
          label={data.toCook ? strings.recipe.toCookRemove : strings.recipe.toCookAdd}
          onPress={() => {
            flagsMutation.mutate({ toCook: !data.toCook });
          }}
        />
        <GlassIconButton
          plain
          disabled={flagsMutation.isPending}
          icon={data.isFavorite ? "heartFilled" : "heart"}
          color={data.isFavorite ? tokens.coralText : tokens.text}
          activeBg={data.isFavorite ? tokens.coralTint : undefined}
          label={data.isFavorite ? strings.recipe.favoriteRemove : strings.recipe.favoriteAdd}
          onPress={() => {
            flagsMutation.mutate({ isFavorite: !data.isFavorite });
          }}
        />
        <GlassIconButton
          plain
          icon="share"
          label={strings.recipe.menuShare}
          onPress={handleShare}
        />
      </View>
      <ScrollView
        ref={scroll}
        stickyHeaderIndices={[1]}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={styles.content}
      >
        <View style={styles.summary}>
          {data.imageAssetId !== null && !heroImageError ? (
            <Pressable
              accessibilityRole="button"
              style={styles.heroCard}
              accessibilityLabel={strings.capture.actions.viewFullscreen}
              onPress={() => setViewer(true)}
            >
              <Image
                source={api.assetImageSource(data.imageAssetId, "card")}
                placeholder={data.imageThumbhash ? { thumbhash: data.imageThumbhash } : null}
                placeholderContentFit="cover"
                transition={200}
                onError={() => setFailedHeroAssetId(data.imageAssetId)}
                style={styles.heroImage}
                contentFit="cover"
              />
            </Pressable>
          ) : null}
          <View style={styles.block}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
              <AppText variant="recipeTitle" style={{ flex: 1 }}>
                {data.title}
              </AppText>
              {!hasHero ? (
                <View style={styles.stamp}>
                  <CoverArt
                    title={data.title}
                    seed={placeholderIndex(data.id, PLACEHOLDER_COUNT)}
                  />
                </View>
              ) : null}
            </View>
            {metadata ? (
              <AppText variant="secondary" tone="olive">
                {metadata}
              </AppText>
            ) : null}
            {description ? (
              <View>
                <AppText
                  variant="secondary"
                  tone="secondary"
                  {...(longDescription && !showDescription ? { numberOfLines: 3 } : {})}
                >
                  {description}
                </AppText>
                {longDescription ? (
                  <Tactile
                    style={styles.expand}
                    accessibilityState={{ expanded: showDescription }}
                    onPress={() => setShowDescription(!showDescription)}
                  >
                    <AppText tone="olive" variant="secondary" style={styles.bold}>
                      {showDescription ? strings.recipe.less : strings.recipe.more}
                    </AppText>
                    <Icon
                      name={showDescription ? "chevronUp" : "chevronDown"}
                      color={tokens.oliveText}
                      size={16}
                    />
                  </Tactile>
                ) : null}
              </View>
            ) : null}
            {offline ? (
              <Tactile style={styles.sourceRow} onPress={() => void recipe.refetch()}>
                <Icon name="cloudOff" size={20} color={tokens.textSecondary} />
                <AppText variant="secondary" tone="secondary" style={styles.rowText}>
                  {strings.library.stale}
                </AppText>
                <Icon name="rotateCcw" size={20} color={tokens.oliveText} />
              </Tactile>
            ) : null}
          </View>

          {times.length > 0 ? (
            <View style={[styles.facts, { borderColor: tokens.hairline }]}>
              {times.map((pill) => (
                <TimePill
                  key={pill.kind}
                  icon={pillIcons[pill.kind]}
                  label={pill.label}
                  value={pill.value}
                  estimated={data.timesEstimated}
                />
              ))}
            </View>
          ) : null}
        </View>

        <View
          onLayout={(e) => {
            tabsY.current = e.nativeEvent.layout.y;
          }}
          style={[styles.sectionTabs, { backgroundColor: tokens.background }]}
        >
          <Segments
            selected={section}
            options={
              [
                { value: "ingredients", label: strings.recipe.ingredients },
                { value: "steps", label: strings.recipe.steps },
                { value: "notes", label: strings.recipe.notebook },
              ] as const
            }
            onSelect={(next) => {
              if (next === section) return;
              setSection(next);
              requestAnimationFrame(() =>
                scroll.current?.scrollTo({ y: tabsY.current, animated: true }),
              );
            }}
          />
        </View>
        {section === "ingredients" ? (
          <View style={styles.panel}>
            <View style={styles.stepperRow}>
              <AppText
                variant="secondary"
                tone={prepared > 0 ? "olive" : "secondary"}
                style={styles.bold}
              >
                {strings.recipe.checklist(prepared, rows.length)}
              </AppText>
              {base !== null && servings !== null ? (
                <ServingsStepper
                  value={servings}
                  min={MIN_SERVINGS}
                  max={maxServingsFor(base)}
                  onChange={setWanted}
                  label={strings.recipe.servings(servings)}
                  decreaseLabel={strings.recipe.decrease}
                  increaseLabel={strings.recipe.increase}
                  adjusted={adjusted}
                  onReset={() => setWanted(base)}
                  resetLabel={strings.recipe.resetTo(base)}
                />
              ) : null}
            </View>
            {yieldText || data.servingsEstimated || base === null ? (
              <AppText variant="secondary" tone="secondary">
                {[
                  yieldText,
                  data.servingsEstimated ? strings.recipe.servingsEstimated : null,
                  !yieldText && base === null ? strings.recipe.servingsUnknown : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </AppText>
            ) : null}
            {rows.length > 0 ? (
              <RecipeCostButton recipe={data} units={units.data} servings={servings} />
            ) : null}
            {rows.length === 0 ? (
              <Button
                icon="plus"
                variant="secondary"
                label={strings.editor.actions.addIngredient}
                onPress={() => editing("ingredients")}
              />
            ) : null}

            <View style={{ gap: 10 }}>
              {adjusted && hasUnquantified ? (
                <View style={[styles.noticeBox, { backgroundColor: tokens.oliveTint }]}>
                  <AppText variant="caption" tone="olive">
                    {strings.recipe.unquantifiedNotice}
                  </AppText>
                </View>
              ) : null}

              {groups.map((group) => (
                <View key={group.key} style={styles.group}>
                  {group.title === null ? null : (
                    <AppText variant="secondary" tone="secondary" style={styles.groupTitle}>
                      {group.title}
                    </AppText>
                  )}
                  {group.rows.map((row) => (
                    <IngredientRow
                      key={row.key}
                      row={row}
                      checked={checkedKeys.has(row.key)}
                      toggle={toggleChecked}
                    />
                  ))}
                </View>
              ))}
            </View>
          </View>
        ) : section === "steps" ? (
          <View style={styles.instructions}>
            {data.steps.length === 0 ? (
              <AppText tone="secondary">{strings.cooking.noSteps}</AppText>
            ) : null}
            {data.steps.map((step, index) => {
              const sectionTitle = step.sectionTitle?.trim() || null;
              const prevSectionTitle =
                index > 0 ? data.steps[index - 1]?.sectionTitle?.trim() || null : null;
              const showSectionHeading = sectionTitle !== null && sectionTitle !== prevSectionTitle;
              const durations = stepTimers(step);
              return (
                <View key={step.key} style={styles.stepWrap}>
                  {showSectionHeading ? (
                    <AppText variant="secondary" tone="olive" style={styles.stepSectionHeading}>
                      {sectionTitle}
                    </AppText>
                  ) : null}
                  <View style={styles.step}>
                    <View style={[styles.stepNumber, { backgroundColor: tokens.olive }]}>
                      <AppText
                        variant="secondary"
                        style={[styles.stepNumberText, { color: tokens.onOlive }]}
                      >
                        {String(index + 1)}
                      </AppText>
                    </View>
                    <View style={styles.stepBody}>
                      <AppText style={{ fontSize: 18, lineHeight: 29 }}>{step.text}</AppText>
                      {durations.length > 0 ? (
                        <View style={styles.durationRow}>
                          {durations.map((dur) => (
                            <Tactile
                              pulse="medium"
                              key={dur.id}
                              onPress={() => startCooking(index, dur.seconds)}
                              accessibilityRole="button"
                              accessibilityLabel={strings.recipe.tapToStartTimer(dur.label)}
                              style={[styles.durationPill, { backgroundColor: tokens.mintTint }]}
                            >
                              <Icon name="timer" size={18} color={tokens.mintText} />
                              <Text style={[styles.durationPillText, { color: tokens.mintText }]}>
                                {dur.label}
                              </Text>
                            </Tactile>
                          ))}
                        </View>
                      ) : null}
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        ) : (
          <View style={styles.panel}>
            <View style={styles.section}>
              <ListGroupBox>
                <ListRow
                  title={strings.recipe.collectionsTitle}
                  {...(data.collections.length
                    ? { description: data.collections.map((entry) => entry.name).join(" · ") }
                    : {})}
                  leading={<Icon name="folder" size={22} color={tokens.oliveText} />}
                  trailing={<Icon name="chevronRight" size={18} color={tokens.textSecondary} />}
                  onPress={() => setCollectionsOpen(true)}
                />
                <ListRow
                  title={strings.recipe.tagsTitle}
                  {...(data.tags.length
                    ? {
                        description: data.tags
                          .map((tag) =>
                            tag.kind === "season"
                              ? (strings.seasons[tag.name as Season] ?? tag.name)
                              : tag.name,
                          )
                          .join(" · "),
                      }
                    : {})}
                  leading={<Icon name="bookmark" size={22} color={tokens.oliveText} />}
                  trailing={<Icon name="chevronRight" size={18} color={tokens.textSecondary} />}
                  onPress={() => setTagsOpen(true)}
                />
              </ListGroupBox>
              {source === null ? null : data.source.url !== null &&
                isSafeHttpUrl(data.source.url) ? (
                <Pressable
                  onPress={() => {
                    if (data.source.url !== null) void handleOpenSourceUrl(data.source.url);
                  }}
                  style={styles.sourceRow}
                  accessibilityRole="link"
                  accessibilityLabel={strings.recipe.openSource}
                >
                  <AppText variant="secondary" tone="olive" style={[styles.bold, styles.rowText]}>
                    {source}
                  </AppText>
                  <Icon name="externalLink" size={14} color={tokens.oliveText} />
                </Pressable>
              ) : (
                <AppText variant="secondary" tone="olive">
                  {source}
                </AppText>
              )}

              {data.origin !== RECIPE_ORIGINS.MANUAL ? <Provenance id={id} /> : null}
            </View>
            <View style={styles.section}>
              <View style={styles.historyHeader}>
                <View>
                  <AppText variant="section">{strings.recipe.cookHistoryTitle}</AppText>
                  <AppText variant="caption" tone="secondary">
                    {data.cookCount > 0
                      ? strings.recipe.cookedCount(data.cookCount)
                      : strings.recipe.neverCooked}
                  </AppText>
                </View>
                <Button
                  label={strings.recipe.logCookNow}
                  variant="secondary"
                  onPress={() => setLogOpen(true)}
                />
              </View>

              <View style={styles.starsBar}>
                {[1, 2, 3, 4, 5].map((value) => {
                  const filled = data.rating !== null && value <= data.rating;
                  return (
                    <Pressable
                      key={value}
                      disabled={flagsMutation.isPending}
                      accessibilityState={{ selected: data.rating === value }}
                      onPress={() => {
                        feedback("selection");
                        flagsMutation.mutate({ rating: data.rating === value ? null : value });
                      }}
                      style={styles.starTap}
                      accessibilityRole="button"
                      accessibilityLabel={strings.recipe.starRatingLabel(value)}
                    >
                      <Icon
                        name={filled ? "starFilled" : "star"}
                        size={26}
                        color={filled ? tokens.coralText : tokens.textSecondary}
                      />
                    </Pressable>
                  );
                })}
              </View>

              {cookLogs.isError ? (
                <Button
                  variant="secondary"
                  label={strings.library.retry}
                  onPress={() => void cookLogs.refetch()}
                />
              ) : null}
              {(cookLogs.data?.items ?? []).slice(0, 5).map((entry) => (
                <View key={entry.id} style={[styles.logCard, { borderTopColor: tokens.hairline }]}>
                  <View style={styles.logTop}>
                    <AppText variant="caption" tone="secondary" style={styles.bold}>
                      {formatDateShort(entry.cookedAt)}
                      {entry.servings !== null
                        ? ` · ${strings.library.servings(entry.servings)}`
                        : ""}
                    </AppText>
                    {entry.rating !== null ? (
                      <View style={styles.logStars}>
                        <Icon name="starFilled" size={12} color={tokens.coralText} />
                        <AppText variant="caption" style={styles.bold}>
                          {strings.recipe.ratingOutOfFive(entry.rating)}
                        </AppText>
                      </View>
                    ) : null}
                  </View>
                  {entry.note === null ? null : <AppText variant="secondary">{entry.note}</AppText>}
                </View>
              ))}
            </View>
            <Tactile
              onPress={handleDelete}
              disabled={deleteMutation.isPending}
              style={styles.delete}
            >
              <Icon name="trash" size={18} color={tokens.coralText} />
              <AppText variant="secondary" tone="coral">
                {strings.recipe.menuDelete}
              </AppText>
            </Tactile>
          </View>
        )}
      </ScrollView>
      <View
        style={[
          styles.dock,
          {
            paddingBottom: Math.max(insets.bottom, 12),
            backgroundColor: tokens.card,
            borderColor: tokens.hairline,
          },
        ]}
      >
        <GlassIconButton
          plain
          icon="edit"
          color={tokens.oliveText}
          label={strings.recipe.menuEdit}
          onPress={() => editing(section === "notes" ? "basics" : section)}
        />
        <View style={{ flex: 1 }}>
          <Button
            icon={data.steps.length ? "chefHat" : "plus"}
            label={
              !data.steps.length
                ? strings.editor.actions.addStep
                : resumeStep !== null
                  ? strings.recipe.resumeCooking(Math.min(resumeStep + 1, data.steps.length))
                  : strings.recipe.startCooking
            }
            onPress={() => (data.steps.length ? startCooking() : editing("steps"))}
          />
        </View>
      </View>

      {toastMessage === null ? null : (
        <View style={[styles.toast, { backgroundColor: tokens.text }]}>
          <Text style={[styles.toastText, { color: tokens.background }]}>{toastMessage}</Text>
        </View>
      )}

      <CollectionsPickerModal
        visible={collectionsOpen}
        collections={facets.data?.collections ?? []}
        selectedIds={selectedCollectionIds}
        failed={setCollectionsMutation.isError || facets.isError}
        saving={setCollectionsMutation.isPending}
        onToggle={toggleCollection}
        onClose={() => setCollectionsOpen(false)}
      />

      <TagsPickerModal
        visible={tagsOpen}
        tags={facets.data?.tags ?? []}
        selectedIds={selectedTagIds}
        failed={setTagsMutation.isError || createTagMutation.isError || facets.isError}
        saving={setTagsMutation.isPending || createTagMutation.isPending}
        onToggle={toggleTag}
        onCreateTag={(name, onSuccess) => createTagMutation.mutate(name, { onSuccess })}
        onClose={() => {
          setTagsOpen(false);
          if (!createTagMutation.isPending) createTagMutation.reset();
          if (!setTagsMutation.isPending) setTagsMutation.reset();
        }}
      />

      {logOpen ? (
        <LogCookModal
          failed={logCookMutation.isError}
          visible={logOpen}
          initialRating={data.rating}
          servings={servings}
          saving={logCookMutation.isPending}
          onSave={(input) => logCookMutation.mutate(input)}
          onClose={() => {
            if (!logCookMutation.isPending) {
              setLogOpen(false);
              logCookMutation.reset();
            }
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, width: "100%", maxWidth: 760, alignSelf: "center" },
  toolbarRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 4,
    gap: 6,
  },
  content: { paddingHorizontal: 18, paddingBottom: 36 },
  summary: { gap: 10, paddingTop: 4, paddingBottom: 4 },
  sectionTabs: { paddingVertical: 4 },
  panel: { gap: 8, paddingTop: 4 },
  delete: {
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
    minHeight: 52,
  },
  heroCard: {
    borderRadius: radii.card,
    borderCurve: "continuous",
    overflow: "hidden",
    marginBottom: 4,
  },
  heroImage: { width: "100%", aspectRatio: 1.65, maxHeight: 440 },
  stamp: { width: 96, height: 96, borderRadius: 24, overflow: "hidden" },
  facts: {
    paddingVertical: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  instructions: { gap: 18, paddingHorizontal: 3, paddingVertical: 10 },
  dock: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 18,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  block: { gap: 8 },
  sourceRow: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6 },
  expand: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44 },
  stepperRow: {
    justifyContent: "space-between",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flexWrap: "wrap",
  },
  section: { paddingVertical: 8, gap: 8 },
  noticeBox: { borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  group: { gap: 2 },
  groupTitle: { fontWeight: "700", marginTop: 6 },
  rowText: { flex: 1 },
  stepWrap: { gap: 4 },
  stepSectionHeading: { fontWeight: "700", marginTop: 8 },
  step: { flexDirection: "row", gap: 12, alignItems: "flex-start", paddingVertical: 6 },
  stepBody: { flex: 1, gap: 8 },
  stepNumber: {
    minWidth: 28,
    minHeight: 28,
    paddingHorizontal: 5,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  stepNumberText: { fontWeight: "600" },
  durationRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  durationPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 14,
    minHeight: 44,
    borderRadius: radii.capsule,
  },
  durationPillText: { fontSize: 16, fontWeight: "700", fontVariant: ["tabular-nums"] },
  historyHeader: {
    flexWrap: "wrap",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  starsBar: { flexDirection: "row", gap: 6 },
  starTap: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  logCard: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 12, gap: 6 },
  logTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  logStars: { flexDirection: "row", alignItems: "center", gap: 4 },
  bold: { fontWeight: "700" },
  toast: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 110,
    borderRadius: radii.capsule,
    paddingHorizontal: 18,
    paddingVertical: 13,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  toastText: { flex: 1, fontSize: 14, fontWeight: "600" },
});
