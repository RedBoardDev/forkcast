import { createCookLog, type RecipeView } from "@forkcast/core/contracts";
import { formatCountdown, formatDurationPill, matchStepIngredients } from "@forkcast/core/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useKeepAwake } from "expo-keep-awake";
import { useLocalSearchParams, usePreventRemove, useRouter } from "expo-router";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  AppState,
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  type CookingTimer,
  timerRemainingSeconds,
  useCookingStore,
} from "../../features/cooking/store";
import { changeTimers, startTimer } from "../../features/cooking/timers";
import {
  buildIngredientGroups,
  defaultServings,
  formatYieldLabel,
  type IngredientGroup,
  recipeOptions,
  stepTimers,
  unitsOptions,
} from "../../features/recipe/display";
import { IngredientRow } from "../../features/recipe/ingredient-row";
import { useApi } from "../../lib/api/session";
import { usePreferences } from "../../lib/preferences";
import { strings } from "../../lib/strings";
import {
  AppText,
  Button,
  Centered,
  GlassIconButton,
  Icon,
  Loading,
  radii,
  Tactile,
  TaskModal,
  useTokens,
} from "../../ui";
import { feedback } from "../../ui/feedback";
import { TaskScreen } from "../../ui/task-screen";

type CookingStep = RecipeView["steps"][number];

const StepPage = memo(function StepPage({
  currentStep,
  nextStep,
  stepIndex,
  totalSteps,
  width,
  flatRows,
  alertUnavailable,
  recipeTitle,
  goToStep,
}: {
  currentStep: CookingStep;
  nextStep: CookingStep | undefined;
  stepIndex: number;
  totalSteps: number;
  width: number;
  flatRows: IngredientGroup["rows"];
  alertUnavailable: boolean;
  recipeTitle: string;
  goToStep: (index: number) => void;
}) {
  const tokens = useTokens();
  const checked = useCookingStore((state) => state.checkedKeys);
  const toggle = useCookingStore((state) => state.toggleChecked);
  const stepRows = useMemo(() => {
    const keys = new Set(
      matchStepIngredients(
        currentStep.text,
        flatRows.map((row) => ({ key: row.key, nameText: row.name })),
      ),
    );
    return flatRows.filter((row) => keys.has(row.key));
  }, [currentStep, flatRows]);
  const stepDurations = useMemo(() => stepTimers(currentStep), [currentStep]);
  return (
    <ScrollView style={{ width }} directionalLockEnabled contentContainerStyle={styles.stepContent}>
      {alertUnavailable ? (
        <AppText tone="secondary" variant="caption">
          {strings.cooking.noAlert}
        </AppText>
      ) : null}
      <View style={styles.stepHeading}>
        <AppText variant="section" tone="mint">
          {strings.cooking.stepOf(stepIndex + 1, totalSteps)}
        </AppText>
        {currentStep.sectionTitle?.trim() ? (
          <AppText variant="secondary" tone="secondary">
            {currentStep.sectionTitle.trim()}
          </AppText>
        ) : null}
      </View>
      <AppText variant="cookingStep">{currentStep.text}</AppText>
      {stepDurations.length > 0 ? (
        <View style={styles.stepNumberRow}>
          {stepDurations.map((dur) => (
            <Pressable
              accessibilityRole="button"
              key={dur.id}
              onPress={() => {
                feedback("light");
                startTimer(recipeTitle, stepIndex, dur.seconds, dur.label);
              }}
              style={({ pressed }) => [
                styles.startTimerPill,
                { backgroundColor: tokens.mintTint, opacity: pressed ? 0.75 : 1 },
              ]}
            >
              <Icon name="timer" size={21} color={tokens.mintText} />
              <Text style={[styles.startTimerText, { color: tokens.mintText }]}>
                {strings.cooking.startTimer(dur.label)}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {stepRows.length > 0 ? (
        <View style={styles.ingredients}>
          <AppText variant="secondary" tone="secondary" style={styles.bold}>
            {strings.cooking.stepIngredients}
          </AppText>
          {stepRows.map((row) => (
            <IngredientRow
              key={row.key}
              row={row}
              checked={checked.includes(row.key)}
              toggle={toggle}
            />
          ))}
        </View>
      ) : null}

      {nextStep !== undefined ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            feedback("selection");
            goToStep(stepIndex + 1);
          }}
          style={[styles.nextPreview, { borderColor: tokens.hairline }]}
        >
          <View style={styles.nextPreviewTop}>
            <AppText variant="secondary" tone="secondary" style={styles.bold}>
              {strings.cooking.nextStepLabel(stepIndex + 2)}
            </AppText>
            <Icon name="chevronRight" size={15} color={tokens.textSecondary} />
          </View>
          <AppText variant="secondary" tone="secondary" numberOfLines={2}>
            {nextStep.text}
          </AppText>
        </Pressable>
      ) : null}
    </ScrollView>
  );
});

function AwakeDuringCooking() {
  useKeepAwake(undefined, { suppressDeactivateWarnings: true });
  return null;
}

export default function CookingModeScreen() {
  const keepAwake = usePreferences((s) => s.keepAwake);
  const portions = usePreferences((s) => s.servings);

  const {
    id,
    servings: servingsParam,
    step: stepParam,
    timerSec: timerSecParam,
  } = useLocalSearchParams<{
    id: string;
    servings?: string;
    step?: string;
    timerSec?: string;
  }>();

  const api = useApi();
  const router = useRouter();
  const tokens = useTokens();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();

  const recipe = useQuery(recipeOptions(api, id));
  const units = useQuery(unitsOptions(api));

  const store = useCookingStore();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [ingredientsOpen, setIngredientsOpen] = useState(false);
  const [timersOpen, setTimersOpen] = useState(false);
  const [confirmStopId, setConfirmStopId] = useState<string | null>(null);
  const [finishedView, setFinishedView] = useState(false);
  const [endRating, setEndRating] = useState<number | null>(null);
  const [ratingEdited, setRatingEdited] = useState(false);
  const [endNote, setEndNote] = useState("");
  const autoTimerStarted = useRef(false);

  const data = recipe.data;
  const parsedServings = servingsParam ? Number(servingsParam) : NaN;
  const effectiveServings =
    data?.servings === null
      ? null
      : Number.isSafeInteger(parsedServings) && parsedServings > 0
        ? parsedServings
        : data === undefined
          ? null
          : store.recipeId === data.id && store.servings !== null
            ? store.servings
            : (portions ?? defaultServings(data));

  const initialized = useRef<string | null>(null);
  useEffect(() => {
    if (data === undefined || !data.steps.length || initialized.current === data.id) return;
    initialized.current = data.id;
    const parsedStep = stepParam !== undefined ? Number(stepParam) : undefined;
    const clampedStep =
      parsedStep !== undefined && Number.isSafeInteger(parsedStep)
        ? Math.max(0, Math.min(data.steps.length - 1, parsedStep))
        : undefined;
    changeTimers(data.title, (state) =>
      state.startSession(data.id, effectiveServings, clampedStep),
    );
    setEndRating(data.rating);
  }, [data, effectiveServings, stepParam]);

  // Auto-start timer if user tapped a duration pill directly from the recipe detail page.
  useEffect(() => {
    if (data === undefined || !data.steps.length || autoTimerStarted.current || !timerSecParam)
      return;
    const seconds = Number(timerSecParam);
    if (!Number.isSafeInteger(seconds) || seconds <= 0 || seconds > 86400) return;
    autoTimerStarted.current = true;
    startTimer(data.title, useCookingStore.getState().step, seconds, formatDurationPill(seconds));
  }, [data, timerSecParam]);

  // Reconcile running timers every second and on foreground resume.
  useEffect(() => {
    const tick = () => {
      const now = Date.now();
      setNowMs(now);
      const completed = useCookingStore.getState().reconcileTimers(now);
      if (completed.length > 0 && !useCookingStore.getState().muted) {
        feedback("success");
      }
    };
    tick();
    const interval = setInterval(tick, 1000);
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") tick();
    });
    return () => {
      clearInterval(interval);
      sub.remove();
    };
  }, []);

  const logMutation = useMutation({
    mutationFn: () =>
      api.call(createCookLog, {
        params: { id },
        body: {
          rating: endRating,
          note: endNote.trim() === "" ? null : endNote.trim(),
          servings: effectiveServings,
        },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["recipes", "detail", api.baseUrl, id] });
      void queryClient.invalidateQueries({ queryKey: ["recipes", "cook-logs", api.baseUrl, id] });
      void queryClient.invalidateQueries({ queryKey: ["recipes", "list"] });
      void queryClient.invalidateQueries({ queryKey: ["library", "facets"] });
      void queryClient.invalidateQueries({ queryKey: ["search"] });
      disablePrevention();
      changeTimers("", (state) => state.clearSession());
      if (router.canGoBack()) router.back();
      else router.replace("/");
    },
  });

  const groups = useMemo(
    () =>
      data === undefined
        ? []
        : buildIngredientGroups(data, effectiveServings, units.data ?? new Map()),
    [data, effectiveServings, units.data],
  );

  const flatRows = useMemo(() => groups.flatMap((group) => group.rows), [groups]);

  const totalSteps = data?.steps.length ?? 0;
  const stepIndex = Math.max(0, Math.min(Math.max(0, totalSteps - 1), store.step));
  const pager = useRef<FlatList<CookingStep>>(null);
  const [pageWidth, setPageWidth] = useState(0);
  const goToStep = useCallback(
    (index: number) => {
      pager.current?.scrollToIndex({ index, animated: true });
      store.setStep(index);
    },
    [store.setStep],
  );

  const hasTimers = store.recipeId === id && store.timers.some((timer) => timer.status !== "done");
  const confirmExit = (finish: boolean, proceed: () => void) => {
    if (!hasTimers) {
      proceed();
      return;
    }
    const title = finish ? strings.cooking.finishTimers : strings.cooking.closeConfirmTitle;
    const body = finish ? strings.cooking.finishTimersBody : strings.cooking.closeConfirmBody;
    if (Platform.OS === "web") {
      if (globalThis.confirm?.([title, body].join("\n"))) proceed();
      return;
    }
    Alert.alert(title, body, [
      { text: strings.cooking.keepCooking, style: "cancel" },
      { text: finish ? strings.cooking.finish : strings.cooking.leave, onPress: proceed },
    ]);
  };
  const unsavedLog = Boolean(endNote.trim()) || (ratingEdited && endRating !== data?.rating);
  const confirmDiscard = (proceed: () => void) => {
    if (!unsavedLog) return proceed();
    const { discardTitle, discardBody, discardKeep, discardLeave } = strings.editor;
    if (Platform.OS === "web") {
      if (globalThis.confirm?.([discardTitle, discardBody].join("\n"))) proceed();
      return;
    }
    Alert.alert(discardTitle, discardBody, [
      { text: discardKeep, style: "cancel" },
      { text: discardLeave, style: "destructive", onPress: proceed },
    ]);
  };
  const disablePrevention = usePreventRemove(
    hasTimers || unsavedLog || logMutation.isPending,
    ({ repeat }) => {
      if (logMutation.isPending) return;
      confirmDiscard(() => confirmExit(false, repeat));
    },
  );
  if (recipe.isPending && !recipe.isPaused) return <Loading />;
  if (data === undefined || totalSteps === 0) {
    return (
      <Centered>
        <AppText tone="secondary">
          {data ? strings.cooking.noSteps : strings.errors.generic}
        </AppText>
        {data === undefined ? (
          <Button label={strings.library.retry} onPress={() => void recipe.refetch()} />
        ) : null}
        <Button label={strings.library.done} onPress={() => router.back()} />
      </Centered>
    );
  }

  const handleToggleTimer = (timer: CookingTimer) => {
    feedback("selection");
    setConfirmStopId(null);
    changeTimers(data.title, (state) => {
      if (timer.status === "running") state.pauseTimer(timer.id, Date.now());
      else if (timer.status === "paused") state.resumeTimer(timer.id, Date.now(), null);
      else state.dismissTimer(timer.id);
    });
  };

  const adjustTimer = (timer: CookingTimer, action: "extend" | "reset") => {
    feedback("selection");
    setConfirmStopId(null);
    const now = Date.now();
    changeTimers(data.title, (state) => state.adjustTimer(timer.id, action, now));
    setNowMs(now);
  };

  const handleStopTap = (timer: CookingTimer) => {
    if (timer.status === "done" || confirmStopId === timer.id) {
      setConfirmStopId(null);
      changeTimers(data.title, (state) => state.dismissTimer(timer.id));
      return;
    }
    feedback("selection");
    setConfirmStopId(timer.id);
    setTimeout(() => setConfirmStopId((prev) => (prev === timer.id ? null : prev)), 3000);
  };

  const handleClose = () => (router.canGoBack() ? router.back() : router.replace("/"));

  const activeTimers = store.timers;
  const primaryTimer =
    activeTimers.find((t) => t.status === "done") ??
    activeTimers
      .filter((t) => t.status === "running")
      .sort((a, b) => (a.endsAtMs ?? 0) - (b.endsAtMs ?? 0))[0] ??
    activeTimers[0];

  if (finishedView) {
    return (
      <TaskScreen
        title={data.title}
        onClose={handleClose}
        footer={
          <>
            {logMutation.isError ? <AppText tone="coral">{strings.errors.generic}</AppText> : null}
            <Button
              label={logMutation.isPending ? strings.cooking.savingLog : strings.cooking.saveLog}
              disabled={logMutation.isPending}
              onPress={() => logMutation.mutate()}
            />
          </>
        }
      >
        <View style={[styles.doneHero, { backgroundColor: tokens.mintTint }]}>
          <Icon name="chefHat" size={44} color={tokens.mintText} />
        </View>
        <AppText variant="largeTitle" style={styles.textCenter}>
          {strings.cooking.doneTitle}
        </AppText>
        <AppText variant="secondary" tone="secondary" style={styles.textCenter}>
          {strings.cooking.doneSubtitle}
        </AppText>

        <View style={styles.doneCard}>
          <AppText variant="secondary" tone="secondary" style={styles.bold}>
            {strings.cooking.ratingLabel}
          </AppText>
          <View style={styles.starsRow}>
            {[1, 2, 3, 4, 5].map((value) => {
              const filled = endRating !== null && value <= endRating;
              return (
                <Pressable
                  key={value}
                  accessibilityRole="button"
                  accessibilityLabel={strings.library.rating(value)}
                  disabled={logMutation.isPending}
                  accessibilityState={{ selected: endRating === value }}
                  onPress={() => {
                    feedback("selection");
                    setRatingEdited(true);
                    setEndRating(endRating === value ? null : value);
                  }}
                  style={styles.starBtn}
                >
                  <Icon
                    name={filled ? "starFilled" : "star"}
                    size={32}
                    color={filled ? tokens.coralText : tokens.textSecondary}
                  />
                </Pressable>
              );
            })}
          </View>

          <TextInput
            accessibilityLabel={strings.cooking.notePlaceholder}
            value={endNote}
            maxLength={2000}
            editable={!logMutation.isPending}
            onChangeText={setEndNote}
            placeholder={strings.cooking.notePlaceholder}
            placeholderTextColor={tokens.textSecondary}
            multiline
            numberOfLines={3}
            style={[
              styles.noteInput,
              {
                backgroundColor: tokens.card,
                color: tokens.text,
                borderColor: tokens.hairline,
              },
            ]}
          />
        </View>

        <View style={styles.doneFooterLinks}>
          <Button
            disabled={logMutation.isPending}
            label={strings.cooking.cookAgain}
            variant="secondary"
            onPress={() => setFinishedView(false)}
          />
          <Button
            disabled={logMutation.isPending}
            label={strings.cooking.skipAndClose}
            variant="tertiary"
            onPress={() =>
              confirmDiscard(() => {
                disablePrevention();
                changeTimers("", (state) => state.clearSession());
                handleClose();
              })
            }
          />
        </View>
      </TaskScreen>
    );
  }

  return (
    <View
      style={[
        styles.screen,
        {
          backgroundColor: tokens.background,
          paddingHorizontal: Math.max(insets.left, insets.right),
          paddingTop: insets.top + 8,
          paddingBottom: insets.bottom + 12,
        },
      ]}
    >
      {keepAwake ? <AwakeDuringCooking /> : null}
      <View style={styles.topBar}>
        <GlassIconButton icon="x" label={strings.cooking.leave} onPress={handleClose} />
        <View style={styles.headerMid}>
          <AppText style={styles.bold} numberOfLines={1}>
            {data.title}
          </AppText>
          {effectiveServings !== null ? (
            <AppText variant="secondary" tone="secondary">
              {strings.library.servings(effectiveServings)}
            </AppText>
          ) : null}
        </View>
        <GlassIconButton
          icon={store.muted ? "volumeX" : "volume2"}
          label={store.muted ? strings.cooking.unmute : strings.cooking.mute}
          onPress={() => changeTimers(data.title, (state) => state.toggleMuted())}
        />
      </View>

      <View
        style={styles.continuousProgressWrap}
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 0, max: totalSteps, now: stepIndex + 1 }}
      >
        <View style={[styles.continuousTrack, { backgroundColor: tokens.hairline }]}>
          <View
            style={[
              styles.continuousFill,
              { backgroundColor: tokens.mint, width: `${((stepIndex + 1) * 100) / totalSteps}%` },
            ]}
          />
        </View>
      </View>
      <View style={styles.flex1} onLayout={(e) => setPageWidth(e.nativeEvent.layout.width)}>
        {pageWidth > 0 && store.recipeId === id ? (
          <FlatList
            ref={pager}
            key={pageWidth}
            data={data.steps}
            horizontal
            pagingEnabled
            directionalLockEnabled
            showsHorizontalScrollIndicator={false}
            initialNumToRender={2}
            windowSize={3}
            initialScrollIndex={stepIndex}
            getItemLayout={(_, index) => ({ length: pageWidth, offset: index * pageWidth, index })}
            onMomentumScrollEnd={({ nativeEvent }) => {
              const page = Math.round(nativeEvent.contentOffset.x / pageWidth);
              if (page >= 0 && page < totalSteps && page !== stepIndex) {
                feedback("selection");
                store.setStep(page);
              }
            }}
            renderItem={({ item, index }) => (
              <StepPage
                currentStep={item}
                nextStep={data.steps[index + 1]}
                recipeTitle={data.title}
                flatRows={flatRows}
                stepIndex={index}
                totalSteps={totalSteps}
                width={pageWidth}
                goToStep={goToStep}
                alertUnavailable={
                  !store.muted &&
                  activeTimers.some((timer) => timer.status === "running" && timer.alertUnavailable)
                }
              />
            )}
          />
        ) : null}
      </View>

      {primaryTimer ? (
        <View style={styles.utility}>
          <Tactile
            onPress={() => setTimersOpen(true)}
            style={[
              styles.peek,
              {
                backgroundColor:
                  primaryTimer.status === "done" ? tokens.coralTint : tokens.mintTint,
              },
            ]}
            accessibilityLabel={[
              strings.cooking.timersTitle,
              strings.cooking.timerCount(activeTimers.length),
              primaryTimer.status === "done"
                ? strings.cooking.timerDone
                : formatCountdown(timerRemainingSeconds(primaryTimer, nowMs)),
            ].join(", ")}
          >
            <Icon
              name={primaryTimer.status === "paused" ? "pause" : "timer"}
              size={21}
              color={primaryTimer.status === "done" ? tokens.coralText : tokens.mintText}
            />
            <View style={{ flexShrink: 1 }}>
              <AppText
                tone={primaryTimer.status === "done" ? "coral" : "mint"}
                style={styles.countdown}
              >
                {primaryTimer.status === "done"
                  ? strings.cooking.timerDone
                  : formatCountdown(timerRemainingSeconds(primaryTimer, nowMs))}
              </AppText>
              <AppText variant="caption" tone={primaryTimer.status === "done" ? "coral" : "mint"}>
                {strings.cooking.timerCount(activeTimers.length)}
              </AppText>
            </View>
            <Icon
              name="chevronRight"
              size={16}
              color={primaryTimer.status === "done" ? tokens.coralText : tokens.mintText}
            />
          </Tactile>
        </View>
      ) : null}
      <View style={styles.bottomBar}>
        <GlassIconButton
          disabled={stepIndex === 0}
          label={strings.cooking.previous}
          icon="chevronLeft"
          onPress={() => goToStep(stepIndex - 1)}
        />
        <GlassIconButton
          label={strings.cooking.allIngredients}
          icon="list"
          color={tokens.oliveText}
          onPress={() => setIngredientsOpen(true)}
        />
        <Tactile
          pulse="light"
          onPress={() => {
            if (stepIndex + 1 >= totalSteps) {
              confirmExit(true, () => {
                changeTimers(data.title, (state) => {
                  for (const t of state.timers) state.dismissTimer(t.id);
                });
                setFinishedView(true);
              });
            } else {
              goToStep(stepIndex + 1);
            }
          }}
          style={[styles.navPrimaryButton, { backgroundColor: tokens.olive }]}
        >
          <Text style={[styles.navPrimaryText, { color: tokens.onOlive }]}>
            {stepIndex + 1 >= totalSteps ? strings.cooking.finish : strings.cooking.next}
          </Text>
          <Icon
            name={stepIndex + 1 >= totalSteps ? "check" : "chevronRight"}
            size={18}
            color={tokens.onOlive}
          />
        </Tactile>
      </View>

      <TaskModal
        visible={ingredientsOpen}
        title={(() => {
          const yieldText = formatYieldLabel(data.yieldLabel);
          if (effectiveServings !== null) {
            return `${strings.cooking.allIngredients} · ${strings.library.servings(effectiveServings)}`;
          }
          if (yieldText !== null) {
            return `${strings.cooking.allIngredients} · ${yieldText}`;
          }
          return strings.cooking.allIngredients;
        })()}
        onClose={() => setIngredientsOpen(false)}
        footer={
          <Button
            label={strings.cooking.backToStep(stepIndex + 1)}
            onPress={() => setIngredientsOpen(false)}
          />
        }
      >
        {groups.map((group) => (
          <View key={group.key} style={styles.ingredientGroup}>
            {group.title === null ? null : (
              <AppText variant="secondary" tone="secondary" style={styles.bold}>
                {group.title}
              </AppText>
            )}
            {group.rows.map((row) => (
              <IngredientRow
                key={row.key}
                row={row}
                checked={store.checkedKeys.includes(row.key)}
                toggle={store.toggleChecked}
              />
            ))}
          </View>
        ))}
      </TaskModal>

      <TaskModal
        visible={timersOpen}
        title={strings.cooking.timersTitle}
        onClose={() => setTimersOpen(false)}
        footer={
          <Button
            label={strings.cooking.backToStep(stepIndex + 1)}
            onPress={() => setTimersOpen(false)}
          />
        }
      >
        {activeTimers.length === 0 ? (
          <AppText tone="secondary">{strings.cooking.noTimers}</AppText>
        ) : null}
        {activeTimers.map((timer) => {
          const remaining = timerRemainingSeconds(timer, nowMs);
          const done = timer.status === "done";
          return (
            <View key={timer.id} style={[styles.timerRow, { backgroundColor: tokens.card }]}>
              <View style={styles.flex1}>
                <AppText variant="section" tone={done ? "coral" : "mint"}>
                  {done ? strings.cooking.timerDone : formatCountdown(remaining)}
                </AppText>
                <AppText variant="caption" tone="secondary">
                  {strings.cooking.timerStepMeta(timer.label, timer.stepIndex + 1)}
                </AppText>
              </View>
              <Button
                label={
                  timer.status === "running"
                    ? strings.cooking.pause
                    : done
                      ? strings.cooking.dismiss
                      : strings.cooking.resume
                }
                variant="secondary"
                onPress={() => void handleToggleTimer(timer)}
              />
              <View style={styles.timerAdjust}>
                <Button
                  variant="secondary"
                  label={strings.cooking.extend}
                  onPress={() => adjustTimer(timer, "extend")}
                />
                <Button
                  variant="secondary"
                  label={strings.cooking.restart}
                  onPress={() => adjustTimer(timer, "reset")}
                />
                <GlassIconButton
                  icon="trash"
                  color={tokens.coralText}
                  activeBg={tokens.coralTint}
                  label={strings.library.delete}
                  onPress={() => handleStopTap(timer)}
                />
              </View>
              {confirmStopId === timer.id ? (
                <AppText tone="coral" variant="caption">
                  {strings.cooking.tapAgainToStop}
                </AppText>
              ) : null}
            </View>
          );
        })}
      </TaskModal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, width: "100%", maxWidth: 780, alignSelf: "center" },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    gap: 10,
  },
  headerMid: { flex: 1, alignItems: "center", gap: 3 },
  utility: { flexDirection: "row", paddingHorizontal: 16, gap: 10, paddingTop: 10 },
  peek: {
    minHeight: 54,
    flex: 1,
    paddingHorizontal: 9,
    paddingVertical: 6,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 16,
  },
  countdown: { fontWeight: "600", fontVariant: ["tabular-nums"] },
  continuousProgressWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    marginTop: 12,
  },
  continuousTrack: { flex: 1, height: 4, borderRadius: 3, overflow: "hidden" },
  continuousFill: { height: 4, borderRadius: 3 },
  stepContent: { padding: 22, paddingTop: 24, gap: 18, paddingBottom: 28, flexGrow: 1 },
  stepHeading: { gap: 4 },
  stepNumberRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  startTimerPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radii.capsule,
  },
  startTimerText: { flexShrink: 1, fontSize: 17, fontWeight: "700", fontVariant: ["tabular-nums"] },
  ingredients: { gap: 4 },
  flex1: { flex: 1 },
  nextPreview: {
    marginTop: "auto",
    paddingVertical: 14,
    gap: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  nextPreviewTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  bottomBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 18,
    paddingTop: 12,
  },
  navPrimaryButton: {
    flex: 1,
    minHeight: 56,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.capsule,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  navPrimaryText: { flexShrink: 1, fontSize: 17, fontWeight: "600" },
  ingredientGroup: { gap: 4 },
  timerAdjust: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  timerRow: {
    flexWrap: "wrap",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 14,
    borderRadius: 18,
  },
  doneHero: {
    alignSelf: "center",
    width: 88,
    height: 88,
    borderRadius: 44,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 12,
  },
  textCenter: { textAlign: "center" },
  doneCard: { width: "100%", gap: 12 },
  starsRow: { flexDirection: "row", justifyContent: "center", gap: 6 },
  starBtn: { width: 46, height: 46, alignItems: "center", justifyContent: "center" },
  noteInput: {
    minHeight: 96,
    maxHeight: 180,
    borderRadius: 18,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    textAlignVertical: "top",
    fontSize: 15,
  },
  doneFooterLinks: { width: "100%", gap: 10 },
  bold: { fontWeight: "700" },
});
