import {
  CAPTURE_REASON_CODES,
  CAPTURE_STATUSES,
  type CaptureInputKind,
  type CaptureSummary,
  deleteCapture,
  retryCapture,
} from "@forkcast/core/contracts";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  deleteOutboxEntry,
  drainOutbox,
  isDurableOffline,
  type OutboxEntry,
  retryOutboxEntry,
  useOutboxEntries,
} from "../../features/capture/outbox";
import {
  captureListOptions,
  captureReasonLabel,
  invalidateCaptureQueries,
  isCaptureAttention,
  isCaptureProcessing,
  type RecoveryActionKind,
  resolveRecoveryPlan,
} from "../../features/capture/queries";
import { isApiError } from "../../lib/api/client";
import { useApi, useSession } from "../../lib/api/session";
import { strings } from "../../lib/strings";
import {
  AppText,
  Button,
  EmptyState,
  GlassIconButton,
  Icon,
  type IconName,
  Loading,
  radii,
  Tactile,
  useTokens,
} from "../../ui";
import { useRefreshControl } from "../../ui/refresh-control";

const iconForInputKind = (kind: CaptureInputKind): IconName => {
  switch (kind) {
    case "url":
      return "link";
    case "audio":
      return "mic";
    case "prompt":
      return "sparkles";
    case "text":
      return "fileText";
    case "image":
      return "image";
    case "video":
      return "video";
  }
};

const outboxPreview = (entry: OutboxEntry): string => {
  if (entry.meta.url) return entry.meta.url;
  if (entry.meta.text) return entry.meta.text;
  if (entry.meta.note) return entry.meta.note;
  const firstFile = entry.files[0];
  if (firstFile !== undefined) return firstFile.filename;
  return strings.capture.inputKinds[entry.meta.inputKind];
};

const captureTitle = (item: CaptureSummary): string => {
  if (item.titleHint && item.titleHint.trim() !== "") return item.titleHint;
  if (item.sourceUrl && item.sourceUrl.trim() !== "") return item.sourceUrl;
  return strings.capture.inputKinds[item.inputKind];
};

const recoveryLabelAndIcon = (action: RecoveryActionKind): { label: string; icon: IconName } => {
  switch (action) {
    case "open_duplicate":
      return { label: strings.capture.actions.openRecipe, icon: "externalLink" };
    case "retry_duplicate":
      return { label: strings.capture.actions.retryDuplicate, icon: "rotateCcw" };
    case "paste_text":
      return { label: strings.capture.actions.completeWithText, icon: "clipboard" };
    case "screenshots":
      return { label: strings.capture.actions.completeWithScreenshots, icon: "image" };
    case "video":
      return { label: strings.capture.actions.completeWithVideo, icon: "video" };
    case "manual":
      return { label: strings.capture.actions.writeManually, icon: "edit" };
    case "retry":
      return { label: strings.capture.actions.retry, icon: "rotateCcw" };
  }
};

export default function CapturesHubScreen() {
  const api = useApi();
  const { state: sessionState } = useSession();
  const router = useRouter();
  const tokens = useTokens();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();

  const [pendingItemId, setPendingItemId] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [expandedAttentionIds, setExpandedAttentionIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  const instanceId = sessionState.status === "paired" ? sessionState.session.instanceId : null;
  const pending = useOutboxEntries(instanceId);
  const query = useInfiniteQuery(captureListOptions(api));
  const outboxEntries = pending.filter(
    (entry) => !query.data?.items.some((item) => item.id === entry.id),
  );

  const retryServerMutation = useMutation({
    mutationFn: (item: CaptureSummary) => {
      setPendingItemId(item.id);
      setMutationError(null);
      return api.call(retryCapture, {
        params: { id: item.id },
        body: {
          expectedRunNo: item.runNo,
          allowDuplicate: item.reasonCode === CAPTURE_REASON_CODES.DUPLICATE_URL,
        },
      });
    },
    onSuccess: () => {
      void invalidateCaptureQueries(queryClient);
    },
    onError: () => {
      setMutationError(strings.capture.hubMutationError);
    },
    onSettled: () => {
      setPendingItemId(null);
    },
  });

  const deleteServerMutation = useMutation({
    mutationFn: (id: string) => {
      setPendingItemId(id);
      setMutationError(null);
      return api.call(deleteCapture, { params: { id } });
    },
    onSuccess: () => {
      void invalidateCaptureQueries(queryClient);
    },
    onError: () => {
      setMutationError(strings.capture.hubMutationError);
    },
    onSettled: () => {
      setPendingItemId(null);
    },
  });

  const handleRetryOutbox = async (id: string) => {
    setMutationError(null);
    try {
      await retryOutboxEntry(id);
      if (instanceId !== null) {
        const result = await drainOutbox(api, instanceId);
        if (result.authFailed) setMutationError(strings.errors.UNAUTHENTICATED);
        void invalidateCaptureQueries(queryClient);
      }
    } catch {
      setMutationError(strings.capture.hubMutationError);
    }
  };

  const confirmDelete = (onConfirm: () => void) => {
    if (Platform.OS === "web") {
      const ok =
        typeof globalThis.confirm === "function"
          ? globalThis.confirm(
              `${strings.capture.deleteConfirmTitle}\n${strings.capture.deleteConfirmBody}`,
            )
          : true;
      if (ok) onConfirm();
      return;
    }
    Alert.alert(strings.capture.deleteConfirmTitle, strings.capture.deleteConfirmBody, [
      { text: strings.library.cancel, style: "cancel" },
      { text: strings.capture.actions.delete, style: "destructive", onPress: onConfirm },
    ]);
  };

  const toggleAttentionOptions = (id: string) => {
    setExpandedAttentionIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const runRecoveryAction = (item: CaptureSummary, action: RecoveryActionKind) => {
    switch (action) {
      case "open_duplicate": {
        const dupId = item.duplicateRecipeId;
        if (dupId) {
          router.push({ pathname: "/recipe/[id]", params: { id: dupId } });
        }
        return;
      }
      case "retry_duplicate":
      case "retry":
        retryServerMutation.mutate(item);
        return;
      case "paste_text":
        router.push({
          pathname: "/capture/new",
          params: {
            kind: "text",
            supersedesId: item.id,
            ...(item.sourceUrl ? { initialUrl: item.sourceUrl } : {}),
          },
        });
        return;
      case "screenshots":
        router.push({
          pathname: "/capture/media",
          params: {
            kind: "image",
            supersedesId: item.id,
            ...(item.sourceUrl ? { initialUrl: item.sourceUrl } : {}),
          },
        });
        return;
      case "video":
        router.push({
          pathname: "/capture/media",
          params: {
            kind: "video",
            supersedesId: item.id,
            ...(item.sourceUrl ? { initialUrl: item.sourceUrl } : {}),
          },
        });
        return;
      case "manual":
        router.push({
          pathname: "/capture/[id]",
          params: { id: item.id, manual: "1" },
        });
        return;
    }
  };

  const serverItems = query.data?.items ?? [];

  const { processing, ready, attention } = useMemo(() => {
    const proc: CaptureSummary[] = [];
    const rdy: CaptureSummary[] = [];
    const attn: CaptureSummary[] = [];
    for (const item of serverItems) {
      if (isCaptureProcessing(item.status)) proc.push(item);
      else if (item.status === CAPTURE_STATUSES.DRAFT_READY) rdy.push(item);
      else if (isCaptureAttention(item.status)) attn.push(item);
    }
    return { processing: proc, ready: rdy, attention: attn };
  }, [serverItems]);

  const unavailable =
    query.isPaused || (isApiError(query.failureReason) && query.failureReason.code === "NETWORK");
  const offline = isDurableOffline && unavailable;
  const totalVisible = outboxEntries.length + processing.length + ready.length + attention.length;

  const handleRefresh = () => {
    setMutationError(null);
    if (instanceId !== null) {
      void drainOutbox(api, instanceId)
        .then((res) => {
          if (res.sentIds.length > 0) void invalidateCaptureQueries(queryClient);
        })
        .catch(() => setMutationError(strings.capture.hubMutationError));
    }
    return query.refetch();
  };
  const refresh = useRefreshControl(handleRefresh);

  return (
    <View style={[styles.screen, { backgroundColor: tokens.background }]}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: Platform.OS === "android" ? insets.top + 12 : 12,
            paddingLeft: insets.left + 18,
            paddingRight: insets.right + 18,
          },
        ]}
        refreshControl={refresh}
      >
        <AppText variant="largeTitle">{strings.capture.hubTitle}</AppText>
        {totalVisible > 0 && (unavailable || query.isError) ? (
          <View style={styles.offline}>
            <Icon name="cloudOff" size={22} color={tokens.textSecondary} />
            <AppText style={styles.flex1} tone="secondary" variant="secondary">
              {offline && outboxEntries.length
                ? strings.capture.hubWaiting
                : strings.capture.hubLoadError}
            </AppText>
            <GlassIconButton
              plain
              icon="rotateCcw"
              color={tokens.oliveText}
              disabled={query.isRefetching}
              label={strings.library.retry}
              onPress={handleRefresh}
            />
          </View>
        ) : null}
        {mutationError !== null ? (
          <View
            style={[
              styles.errorBanner,
              { backgroundColor: tokens.coralTint, borderColor: tokens.coral },
            ]}
          >
            <AppText variant="secondary" tone="coral" style={[styles.flex1, styles.bold]}>
              {mutationError}
            </AppText>
            <Pressable
              onPress={() => setMutationError(null)}
              accessibilityRole="button"
              accessibilityLabel={strings.capture.actions.close}
              style={styles.dismissBtn}
            >
              <Icon name="x" size={16} color={tokens.coralText} />
            </Pressable>
          </View>
        ) : null}

        {totalVisible === 0 ? (
          query.isPending && !unavailable ? (
            <Loading />
          ) : unavailable || query.isError ? (
            <EmptyState
              icon={unavailable ? "cloudOff" : "alertCircle"}
              title={unavailable ? strings.library.offline : strings.capture.hubLoadError}
              body={offline ? strings.library.offlineBody : strings.errors.generic}
              action={
                <>
                  {offline ? (
                    <Button
                      icon="plus"
                      label={strings.library.importOffline}
                      onPress={() => router.navigate("/add")}
                    />
                  ) : null}
                  <Button
                    variant={offline ? "tertiary" : "primary"}
                    label={strings.library.retry}
                    disabled={query.isFetching}
                    onPress={handleRefresh}
                  />
                </>
              }
            />
          ) : (
            <EmptyState
              icon="inbox"
              title={strings.capture.hubEmptyTitle}
              body={strings.capture.hubEmptyBody}
              action={
                <Button
                  icon="plus"
                  label={strings.capture.hubAddButton}
                  onPress={() => router.navigate("/add")}
                />
              }
            />
          )
        ) : null}

        {outboxEntries.length > 0 ? (
          <View style={styles.section}>
            <AppText variant="section">{strings.capture.sections.offline}</AppText>
            {outboxEntries.map((entry) => {
              const isDead = entry.status === "dead";
              const isUploading = entry.status === "uploading";
              return (
                <View
                  key={entry.id}
                  style={[
                    styles.itemCard,
                    {
                      borderColor: tokens.hairline,
                    },
                  ]}
                >
                  <View style={styles.itemRow}>
                    <View
                      style={[
                        styles.itemIcon,
                        {
                          backgroundColor: isDead ? tokens.coralTint : tokens.estimatedTint,
                        },
                      ]}
                    >
                      <Icon
                        name={isDead ? "alertCircle" : "cloudOff"}
                        size={18}
                        color={isDead ? tokens.coralText : tokens.estimatedText}
                      />
                    </View>
                    <View style={styles.itemBody}>
                      <AppText variant="body" style={styles.bold} numberOfLines={2}>
                        {outboxPreview(entry)}
                      </AppText>
                      <AppText variant="secondary" tone={isDead ? "coral" : "secondary"}>
                        {entry.status === "retrying" && entry.lastErrorCode === "NETWORK"
                          ? strings.library.draftActivity.offline
                          : strings.capture.outboxStatuses[entry.status]}
                      </AppText>
                      {entry.lastErrorCode &&
                      entry.lastErrorCode !== "NETWORK" &&
                      entry.lastErrorCode in strings.errors ? (
                        <AppText variant="secondary" tone="coral" numberOfLines={2}>
                          {strings.errors[entry.lastErrorCode as keyof typeof strings.errors]}
                        </AppText>
                      ) : null}
                    </View>
                  </View>

                  <View style={styles.actionRow}>
                    <Pressable
                      disabled={isUploading}
                      onPress={() => void handleRetryOutbox(entry.id)}
                      accessibilityRole="button"
                      style={[
                        styles.pillBtn,
                        { backgroundColor: tokens.oliveTint, opacity: isUploading ? 0.5 : 1 },
                      ]}
                    >
                      <Icon name="rotateCcw" size={18} color={tokens.oliveText} />
                      <AppText variant="secondary" tone="olive" style={styles.bold}>
                        {strings.capture.actions.retry}
                      </AppText>
                    </Pressable>
                    <Pressable
                      disabled={isUploading}
                      onPress={() =>
                        confirmDelete(
                          () =>
                            void deleteOutboxEntry(entry.id).catch(() =>
                              setMutationError(strings.capture.hubMutationError),
                            ),
                        )
                      }
                      accessibilityRole="button"
                      style={[
                        styles.pillBtn,
                        { backgroundColor: tokens.coralTint, opacity: isUploading ? 0.5 : 1 },
                      ]}
                    >
                      <Icon name="trash" size={18} color={tokens.coralText} />
                      <AppText variant="secondary" tone="coral" style={styles.bold}>
                        {strings.capture.actions.delete}
                      </AppText>
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </View>
        ) : null}

        {ready.length > 0 ? (
          <View style={styles.section}>
            <AppText variant="section">{strings.capture.sections.ready}</AppText>
            {ready.map((item) => {
              const title = captureTitle(item);
              const busy = pendingItemId === item.id;
              return (
                <View
                  key={item.id}
                  style={[styles.itemCard, styles.itemRow, { borderColor: tokens.hairline }]}
                >
                  <Tactile
                    accessibilityLabel={[title, strings.capture.actions.openReview].join(", ")}
                    style={[styles.itemRow, styles.flex1]}
                    disabled={busy}
                    onPress={() =>
                      router.push({ pathname: "/capture/[id]", params: { id: item.id } })
                    }
                  >
                    <View style={[styles.itemIcon, { backgroundColor: tokens.mintTint }]}>
                      <Icon
                        name={iconForInputKind(item.inputKind)}
                        size={21}
                        color={tokens.mintText}
                      />
                    </View>
                    <View style={styles.itemBody}>
                      <AppText style={styles.bold} numberOfLines={2}>
                        {title}
                      </AppText>
                      <AppText variant="secondary" tone="mint">
                        {[
                          strings.capture.actions.openReview,
                          strings.capture.inputKinds[item.inputKind],
                        ].join(" · ")}
                      </AppText>
                    </View>
                    <Icon name="chevronRight" color={tokens.oliveText} size={19} />
                  </Tactile>
                  <GlassIconButton
                    plain
                    disabled={busy}
                    icon="trash"
                    color={tokens.textSecondary}
                    label={[strings.capture.actions.delete, title].join(" ")}
                    onPress={() => confirmDelete(() => deleteServerMutation.mutate(item.id))}
                  />
                </View>
              );
            })}
          </View>
        ) : null}

        {attention.length > 0 ? (
          <View style={styles.section}>
            <AppText variant="section">{strings.capture.sections.attention}</AppText>
            {attention.map((item) => {
              const title = captureTitle(item);
              const busy = pendingItemId === item.id;
              const plan = resolveRecoveryPlan(item.reasonCode, item.duplicateRecipeId);
              const open = expandedAttentionIds.has(item.id);
              return (
                <View key={item.id} style={[styles.itemCard, { borderColor: tokens.hairline }]}>
                  <View style={styles.itemRow}>
                    <View style={[styles.itemIcon, { backgroundColor: tokens.coralTint }]}>
                      <Icon
                        name={iconForInputKind(item.inputKind)}
                        color={tokens.coralText}
                        size={21}
                      />
                    </View>
                    <View style={styles.itemBody}>
                      <AppText style={styles.bold} numberOfLines={2}>
                        {title}
                      </AppText>
                      <AppText variant="secondary" tone="coral">
                        {captureReasonLabel(item.reasonCode, item.errorMessage)}
                      </AppText>
                    </View>
                    <GlassIconButton
                      disabled={busy}
                      icon={open ? "chevronUp" : "moreHorizontal"}
                      label={
                        open
                          ? strings.capture.actions.hideOptions
                          : strings.capture.actions.moreOptions
                      }
                      onPress={() => toggleAttentionOptions(item.id)}
                    />
                  </View>

                  <Button
                    icon={recoveryLabelAndIcon(plan.primary).icon}
                    variant="secondary"
                    label={recoveryLabelAndIcon(plan.primary).label}
                    disabled={busy}
                    onPress={() => runRecoveryAction(item, plan.primary)}
                  />
                  {open ? (
                    <View>
                      {plan.secondary.map((action) => {
                        const meta = recoveryLabelAndIcon(action);
                        return (
                          <Tactile
                            key={action}
                            disabled={busy}
                            onPress={() => runRecoveryAction(item, action)}
                            style={styles.pillBtn}
                          >
                            <Icon name={meta.icon} color={tokens.oliveText} size={18} />
                            <AppText variant="secondary" tone="olive" style={styles.flex1}>
                              {meta.label}
                            </AppText>
                          </Tactile>
                        );
                      })}
                      <Tactile
                        style={styles.pillBtn}
                        disabled={busy}
                        onPress={() => confirmDelete(() => deleteServerMutation.mutate(item.id))}
                      >
                        <Icon name="trash" color={tokens.coralText} size={18} />
                        <AppText variant="secondary" tone="coral">
                          {strings.capture.actions.delete}
                        </AppText>
                      </Tactile>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        ) : null}

        {processing.length > 0 ? (
          <View style={styles.section}>
            <AppText variant="section">{strings.capture.sections.processing}</AppText>
            {processing.map((item) => (
              <Tactile
                key={item.id}
                style={[styles.itemCard, styles.itemRow, { borderColor: tokens.hairline }]}
                onPress={() => router.push({ pathname: "/capture/[id]", params: { id: item.id } })}
              >
                <View style={[styles.itemIcon, { backgroundColor: tokens.oliveTint }]}>
                  <ActivityIndicator color={tokens.oliveText} />
                </View>
                <View style={styles.itemBody}>
                  <AppText style={styles.bold} numberOfLines={2}>
                    {captureTitle(item)}
                  </AppText>
                  <AppText variant="secondary" tone="secondary">
                    {strings.capture.statuses[item.status]}
                  </AppText>
                </View>
                <Icon name="chevronRight" color={tokens.oliveText} size={18} />
              </Tactile>
            ))}
          </View>
        ) : null}
        {query.hasNextPage ? (
          <Button
            variant="secondary"
            disabled={query.isFetching}
            label={query.isFetchingNextPage ? strings.loading : strings.library.more}
            onPress={() => void query.fetchNextPage({ cancelRefetch: false })}
          />
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, maxWidth: 720, width: "100%", alignSelf: "center" },
  bold: { fontWeight: "600" },
  flex1: { flex: 1 },
  content: {
    flexGrow: 1,
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
    padding: 16,
    gap: 20,
    paddingBottom: 40,
  },
  offline: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 4 },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
  },
  dismissBtn: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  section: { gap: 4 },

  itemCard: {
    paddingVertical: 12,
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  itemRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  itemIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  itemBody: { flex: 1, gap: 3 },
  actionRow: {
    paddingLeft: 52,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  pillBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    minHeight: 44,
    borderRadius: radii.capsule,
  },
});
