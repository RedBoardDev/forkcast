import {
  CAPTURE_REASON_CODES,
  CAPTURE_STATUSES,
  type CaptureDetail,
  type CaptureEvidenceItem,
  commitCapture,
  deleteCapture,
  EVIDENCE_KINDS,
  retryCapture,
} from "@forkcast/core/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Platform, Pressable, StyleSheet, View } from "react-native";
import { CaptureProgressCard } from "../../features/capture/progress-card";
import {
  captureDetailOptions,
  captureDraftToEditorInitial,
  captureEvidenceOptions,
  captureReasonLabel,
  invalidateAfterCaptureCommit,
  invalidateCaptureQueries,
  isCaptureAttention,
  isCaptureProcessing,
  localizeWorkerWarning,
  type RecoveryActionKind,
  resolveRecoveryPlan,
} from "../../features/capture/queries";
import { RecipeEditor } from "../../features/recipe/editor";
import type { EditorSubmitPayload } from "../../features/recipe/editor-state";
import { isApiError } from "../../lib/api/client";
import { useApi } from "../../lib/api/session";
import { strings } from "../../lib/strings";
import { AppText, Button, EmptyState, Icon, Loading, radii, TaskModal, useTokens } from "../../ui";

import { ImageViewer } from "../../ui/image-viewer";
import { TaskScreen } from "../../ui/task-screen";

const READABLE_TEXT_KINDS: ReadonlySet<string> = new Set([
  EVIDENCE_KINDS.CAPTION,
  EVIDENCE_KINDS.TRANSCRIPT,
  EVIDENCE_KINDS.USER_TEXT,
  EVIDENCE_KINDS.PAGE_TEXT,
  EVIDENCE_KINDS.PAGE_META,
]);

const formatFrameTime = (item: CaptureEvidenceItem): string | null => {
  const rawTimeMs =
    item.meta !== null && typeof item.meta.timeMs === "number"
      ? item.meta.timeMs
      : (item.asset?.durationMs ?? null);
  if (rawTimeMs === null || !Number.isFinite(rawTimeMs) || rawTimeMs < 0) return null;
  const totalSec = Math.round(rawTimeMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
};

const recoveryLabel = (action: RecoveryActionKind): string => {
  switch (action) {
    case "open_duplicate":
      return strings.capture.actions.openRecipe;
    case "retry_duplicate":
      return strings.capture.actions.retryDuplicate;
    case "paste_text":
      return strings.capture.actions.completeWithText;
    case "screenshots":
      return strings.capture.actions.completeWithScreenshots;
    case "video":
      return strings.capture.actions.completeWithVideo;
    case "manual":
      return strings.capture.actions.writeManually;
    case "retry":
      return strings.capture.actions.retry;
  }
};

interface ZoomImageState {
  readonly assetId: string;
  readonly label: string;
  readonly thumbhash: string | null;
}

const EvidenceMediaCard = ({
  item,
  api,
  onZoom,
}: {
  readonly item: CaptureEvidenceItem;
  readonly api: ReturnType<typeof useApi>;
  readonly onZoom: (zoom: ZoomImageState) => void;
}) => {
  const tokens = useTokens();
  const [failed, setFailed] = useState(false);
  const asset = item.asset;
  if (asset === null) return null;

  const kindLabel = strings.capture.evidenceKinds[item.kind];
  const frameTime = item.kind === EVIDENCE_KINDS.FRAME ? formatFrameTime(item) : null;
  const headerLabel =
    frameTime !== null
      ? strings.capture.review.frameTimestamp(frameTime)
      : strings.capture.review.evidenceOrdinal(kindLabel, item.ordinal);

  return (
    <View style={[styles.evidenceBlock, { backgroundColor: tokens.background }]}>
      <View style={styles.evidenceHeaderRow}>
        <AppText variant="caption" tone="olive" style={styles.bold}>
          {headerLabel}
        </AppText>
        {frameTime !== null ? (
          <View style={[styles.timestampBadge, { backgroundColor: tokens.oliveTint }]}>
            <AppText variant="caption" tone="olive" style={styles.bold}>
              {frameTime}
            </AppText>
          </View>
        ) : null}
      </View>

      {failed ? (
        <View style={[styles.evidenceFallback, { backgroundColor: tokens.card }]}>
          <Icon name="image" size={24} color={tokens.textSecondary} />
          <AppText variant="caption" tone="secondary">
            {strings.capture.review.imageUnavailable}
          </AppText>
        </View>
      ) : (
        <Pressable
          onPress={() =>
            onZoom({
              assetId: asset.id,
              label: headerLabel,
              thumbhash: asset.thumbhash ?? null,
            })
          }
          accessibilityRole="button"
          accessibilityLabel={strings.capture.actions.viewFullscreen}
          style={[styles.evidenceImageWrap, { backgroundColor: tokens.card }]}
        >
          <Image
            source={api.assetImageSource(asset.id, "card")}
            placeholder={asset.thumbhash ? { thumbhash: asset.thumbhash } : null}
            placeholderContentFit="contain"
            transition={200}
            onError={() => setFailed(true)}
            style={styles.evidenceContainImage}
            contentFit="contain"
          />
        </Pressable>
      )}

      {item.textContent ? (
        <AppText variant="secondary" selectable>
          {item.textContent}
        </AppText>
      ) : null}
    </View>
  );
};

export default function CaptureReviewScreen() {
  const api = useApi();
  const router = useRouter();
  const tokens = useTokens();
  const drafts = () => router.dismissTo("/captures");
  const back = () => (router.canGoBack() ? router.back() : drafts());
  const queryClient = useQueryClient();

  const params = useLocalSearchParams<{ id?: string; manual?: string }>();
  const captureId = typeof params.id === "string" ? params.id : "";
  const [manualOverride, setManualOverride] = useState(params.manual === "1");
  const [sourceSheetOpen, setSourceSheetOpen] = useState(false);
  const [technicalOpen, setTechnicalOpen] = useState(false);
  const [moreRecoveryOpen, setMoreRecoveryOpen] = useState(false);
  const [zoomImage, setZoomImage] = useState<ZoomImageState | null>(null);

  const detailQuery = useQuery(captureDetailOptions(api, captureId, captureId !== ""));
  const evidenceQuery = useQuery(captureEvidenceOptions(api, captureId, captureId !== ""));

  const [editing, setEditing] = useState<CaptureDetail | null>(null);
  const [conflict, setConflict] = useState<string | null>(null);
  const [reloadId, setReloadId] = useState(0);
  // A background refresh must never replace a dirty editor or advance its submitted draft version.
  const capture = editing?.id === captureId ? editing : detailQuery.data;
  const reload = async () => {
    const result = await detailQuery.refetch();
    if (result.isError || result.data === undefined) {
      setConflict(strings.editor.conflictReloadError);
      return;
    }
    setConflict(null);
    setEditing(null);
    setReloadId((n) => n + 1);
  };
  const confirmReload = () => {
    if (detailQuery.isFetching) return;
    if (Platform.OS === "web") {
      if (globalThis.confirm?.(strings.editor.reloadWarning)) void reload();
      return;
    }
    Alert.alert(strings.editor.conflictTitle, strings.editor.reloadWarning, [
      { text: strings.library.cancel, style: "cancel" },
      { text: strings.editor.conflictReload, style: "destructive", onPress: () => void reload() },
    ]);
  };
  const pin = useCallback(() => {
    if (capture) setEditing(capture);
  }, [capture]);
  const evidenceRevision =
    capture === undefined ? null : `${capture.status}:${capture.runNo}:${capture.draftVersion}`;
  const lastEvidenceRevisionRef = useRef<string | null>(null);
  const refetchEvidence = evidenceQuery.refetch;

  // Refresh evidence whenever status/run/draft advances OR when user opens the Source sheet.
  useEffect(() => {
    if (captureId === "") return;
    const revisionChanged =
      evidenceRevision !== null && lastEvidenceRevisionRef.current !== evidenceRevision;
    if (revisionChanged) {
      lastEvidenceRevisionRef.current = evidenceRevision;
      void refetchEvidence();
      return;
    }
    if (sourceSheetOpen) {
      void refetchEvidence();
    }
  }, [captureId, evidenceRevision, sourceSheetOpen, refetchEvidence]);

  const retryMutation = useMutation({
    mutationFn: () => {
      const current = detailQuery.data;
      if (current === undefined) throw new Error("Capture not loaded");
      return api.call(retryCapture, {
        params: { id: current.id },
        body: {
          expectedRunNo: current.runNo,
          allowDuplicate: current.reasonCode === CAPTURE_REASON_CODES.DUPLICATE_URL,
        },
      });
    },
    onSuccess: () => {
      setManualOverride(false);
      void invalidateCaptureQueries(queryClient);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => api.call(deleteCapture, { params: { id: captureId } }),
    onSuccess: () => {
      void invalidateCaptureQueries(queryClient);
      drafts();
    },
  });

  const isManualMode = manualOverride || params.manual === "1";

  const editorInitial = useMemo(
    () => (capture !== undefined ? captureDraftToEditorInitial(capture) : null),
    [capture],
  );

  const confirmDelete = () => {
    if (Platform.OS === "web") {
      const ok =
        typeof globalThis.confirm === "function"
          ? globalThis.confirm(
              `${strings.capture.deleteConfirmTitle}\n${strings.capture.deleteConfirmBody}`,
            )
          : true;
      if (ok) deleteMutation.mutate();
      return;
    }
    Alert.alert(strings.capture.deleteConfirmTitle, strings.capture.deleteConfirmBody, [
      { text: strings.library.cancel, style: "cancel" },
      {
        text: strings.capture.actions.delete,
        style: "destructive",
        onPress: () => deleteMutation.mutate(),
      },
    ]);
  };

  if (detailQuery.isPending && !detailQuery.isPaused && capture === undefined) {
    return <Loading />;
  }

  if (capture === undefined) {
    const isNotFound = isApiError(detailQuery.error) && detailQuery.error.status === 404;
    return (
      <TaskScreen title={strings.capture.hubTitle} onClose={back}>
        <EmptyState
          icon="alertCircle"
          title={
            isNotFound
              ? strings.capture.review.notFoundTitle
              : strings.capture.review.loadErrorTitle
          }
          body={
            isNotFound ? strings.capture.review.notFoundBody : strings.capture.review.loadErrorBody
          }
          action={
            isNotFound ? (
              <Button label={strings.capture.actions.viewDrafts} onPress={drafts} />
            ) : (
              <Button
                label={strings.capture.actions.retry}
                onPress={() => void detailQuery.refetch()}
              />
            )
          }
        />
      </TaskScreen>
    );
  }

  if (capture.status === CAPTURE_STATUSES.DISCARDED) {
    return (
      <TaskScreen title={strings.capture.hubTitle} onClose={back}>
        <EmptyState
          icon="trash"
          title={strings.capture.review.discardedTitle}
          body={strings.capture.review.discardedBody}
          action={<Button label={strings.capture.actions.viewDrafts} onPress={drafts} />}
        />
      </TaskScreen>
    );
  }

  if (capture.status === CAPTURE_STATUSES.COMMITTED && capture.committedRecipeId !== null) {
    const committedId = capture.committedRecipeId;
    return (
      <TaskScreen title={strings.capture.hubTitle} onClose={back}>
        <EmptyState
          icon="check"
          title={strings.capture.review.committedTitle}
          body={strings.capture.review.committedBody}
          action={
            <Button
              label={strings.capture.actions.openRecipe}
              onPress={() =>
                router.replace({
                  pathname: "/recipe/[id]",
                  params: { id: committedId },
                })
              }
            />
          }
        />
      </TaskScreen>
    );
  }

  // Live progress screen while server is still acquiring/converting (auto-transitions to editor).
  if (isCaptureProcessing(capture.status) && !isManualMode) {
    return (
      <TaskScreen title={strings.capture.hubTitle} onClose={back}>
        <CaptureProgressCard
          pollError={detailQuery.isError || detailQuery.isPaused}
          onRetryPoll={() => void detailQuery.refetch()}
          status={capture.status}
          sourcePreview={capture.titleHint ?? capture.sourceUrl}
          onContinueInBackground={drafts}
        />
      </TaskScreen>
    );
  }

  if (isCaptureAttention(capture.status) && !isManualMode) {
    const dupId = capture.duplicateRecipeId ?? capture.draft?.duplicateRecipeId ?? null;
    const plan = resolveRecoveryPlan(capture.reasonCode, dupId);

    const runAction = (action: RecoveryActionKind) => {
      switch (action) {
        case "open_duplicate":
          if (dupId) {
            router.replace({ pathname: "/recipe/[id]", params: { id: dupId } });
          }
          return;
        case "retry_duplicate":
        case "retry":
          retryMutation.mutate();
          return;
        case "paste_text":
          router.replace({
            pathname: "/capture/new",
            params: {
              kind: "text",
              supersedesId: capture.id,
              ...(capture.sourceUrl ? { initialUrl: capture.sourceUrl } : {}),
            },
          });
          return;
        case "screenshots":
          router.replace({
            pathname: "/capture/media",
            params: {
              kind: "image",
              supersedesId: capture.id,
              ...(capture.sourceUrl ? { initialUrl: capture.sourceUrl } : {}),
            },
          });
          return;
        case "video":
          router.replace({
            pathname: "/capture/media",
            params: {
              kind: "video",
              supersedesId: capture.id,
              ...(capture.sourceUrl ? { initialUrl: capture.sourceUrl } : {}),
            },
          });
          return;
        case "manual":
          setManualOverride(true);
          return;
      }
    };

    const extraSecondary = plan.secondary;

    return (
      <TaskScreen
        title={strings.capture.hubTitle}
        onClose={back}
        footer={
          <Button
            label={recoveryLabel(plan.primary)}
            disabled={retryMutation.isPending || deleteMutation.isPending}
            onPress={() => runAction(plan.primary)}
          />
        }
      >
        <View style={styles.recovery}>
          <View style={[styles.alertBadge, { backgroundColor: tokens.coralTint }]}>
            <Icon name="alertCircle" size={28} color={tokens.coralText} />
          </View>
          <AppText variant="recipeTitle" style={styles.center} numberOfLines={3}>
            {capture.titleHint ?? capture.sourceUrl ?? strings.capture.statuses[capture.status]}
          </AppText>
          <AppText tone="secondary" style={styles.center}>
            {captureReasonLabel(capture.reasonCode, capture.errorMessage)}
          </AppText>

          {retryMutation.isError || deleteMutation.isError ? (
            <AppText tone="coral">{strings.capture.hubMutationError}</AppText>
          ) : null}
          <View style={styles.recoveryButtons}>
            {extraSecondary.length > 0 ? (
              <>
                <Pressable
                  onPress={() => setMoreRecoveryOpen((prev) => !prev)}
                  accessibilityRole="button"
                  style={styles.disclosureRow}
                >
                  <AppText variant="secondary" tone="secondary" style={styles.bold}>
                    {moreRecoveryOpen
                      ? strings.capture.actions.hideOptions
                      : strings.capture.actions.moreOptions}
                  </AppText>
                  <Icon
                    name={moreRecoveryOpen ? "chevronUp" : "chevronDown"}
                    size={16}
                    color={tokens.textSecondary}
                  />
                </Pressable>

                {moreRecoveryOpen
                  ? extraSecondary.map((action) => (
                      <Button
                        key={action}
                        label={recoveryLabel(action)}
                        variant="tertiary"
                        disabled={retryMutation.isPending || deleteMutation.isPending}
                        onPress={() => runAction(action)}
                      />
                    ))
                  : null}
              </>
            ) : null}

            {moreRecoveryOpen ? (
              <Button
                icon="trash"
                label={strings.capture.actions.delete}
                variant="tertiary"
                disabled={deleteMutation.isPending}
                onPress={confirmDelete}
              />
            ) : null}
          </View>
        </View>
      </TaskScreen>
    );
  }

  const draftWarnings = (capture.draft?.warnings ?? []).map(localizeWorkerWarning);
  const duplicateRecipeId = capture.draft?.duplicateRecipeId ?? capture.duplicateRecipeId ?? null;
  const warningLines = [
    ...(duplicateRecipeId !== null ? [strings.capture.review.duplicateNotice] : []),
    ...draftWarnings,
  ];

  const banner = isManualMode
    ? {
        title: strings.capture.review.manualBannerTitle,
        body: strings.capture.review.manualBannerBody,
      }
    : warningLines.length > 0
      ? {
          title: strings.capture.review.warningsTitle,
          body: warningLines.join(" · "),
        }
      : null;

  const evidenceItems = evidenceQuery.data?.items ?? [];
  const readableItems = evidenceItems.filter(
    (item) =>
      READABLE_TEXT_KINDS.has(item.kind) &&
      item.textContent !== null &&
      item.textContent.trim() !== "",
  );
  const mediaItems = evidenceItems.filter(
    (item) =>
      item.asset !== null &&
      (item.kind === EVIDENCE_KINDS.IMAGE || item.kind === EVIDENCE_KINDS.FRAME),
  );
  const technicalItems = evidenceItems.filter((item) => item.kind === EVIDENCE_KINDS.JSONLD);
  const hasSourceInfo =
    evidenceItems.length > 0 || capture.sourceUrl !== null || capture.evidenceSummary.length > 0;

  const handleCommit = async (payload: EditorSubmitPayload) => {
    const result = await api
      .call(commitCapture, {
        params: { id: capture.id },
        body: {
          draftVersion: capture.draftVersion,
          mode: isManualMode || capture.draft === null ? "manual" : "draft",
          recipe: payload.write,
          tagIds: [...payload.tagIds],
          collectionIds: [...payload.collectionIds],
        },
      })
      .catch((cause: unknown) => {
        if (isApiError(cause) && cause.status === 409) setConflict(strings.capture.review.conflict);
        throw cause;
      });
    queryClient.setQueryData(["recipes", "detail", api.baseUrl, result.recipeId], result.recipe);
    void invalidateAfterCaptureCommit(queryClient);
    return () =>
      router.replace({
        pathname: "/recipe/[id]",
        params: { id: result.recipeId },
      });
  };

  return (
    <>
      {editorInitial !== null ? (
        <RecipeEditor
          key={`${capture.id}-v${capture.draftVersion}-${isManualMode ? "manual" : "draft"}-${reloadId}`}
          onEditing={pin}
          conflictMessage={conflict}
          onReloadConflict={confirmReload}
          mode="review"
          initialValue={editorInitial}
          submitLabel={strings.editor.reviewSubmit}
          banner={banner}
          topAccessory={
            hasSourceInfo || duplicateRecipeId !== null ? (
              <View style={styles.accessoryWrap}>
                {duplicateRecipeId !== null ? (
                  <Pressable
                    onPress={() =>
                      router.push({
                        pathname: "/recipe/[id]",
                        params: { id: duplicateRecipeId },
                      })
                    }
                    accessibilityRole="button"
                    style={[
                      styles.sourceTrigger,
                      { backgroundColor: tokens.oliveTint, borderColor: tokens.oliveText },
                    ]}
                  >
                    <Icon name="externalLink" size={16} color={tokens.oliveText} />
                    <AppText variant="secondary" tone="olive" style={[styles.flex1, styles.bold]}>
                      {strings.capture.actions.openRecipe}
                    </AppText>
                    <Icon name="chevronRight" size={18} color={tokens.oliveText} />
                  </Pressable>
                ) : null}

                {hasSourceInfo ? (
                  <Pressable
                    onPress={() => setSourceSheetOpen(true)}
                    accessibilityRole="button"
                    style={({ pressed }) => [
                      styles.sourceTrigger,
                      {
                        backgroundColor: tokens.card,
                        borderColor: tokens.hairline,
                        opacity: pressed ? 0.8 : 1,
                      },
                    ]}
                  >
                    <View style={[styles.sourceIcon, { backgroundColor: tokens.oliveTint }]}>
                      <Icon name="fileText" size={16} color={tokens.oliveText} />
                    </View>
                    <View style={styles.sourceTextWrap}>
                      <AppText variant="secondary" style={styles.bold}>
                        {strings.capture.actions.showSource}
                      </AppText>
                      {capture.sourceUrl ? (
                        <AppText variant="caption" tone="secondary" numberOfLines={1}>
                          {capture.sourceUrl}
                        </AppText>
                      ) : null}
                    </View>
                    <Icon name="chevronRight" size={18} color={tokens.textSecondary} />
                  </Pressable>
                ) : null}
              </View>
            ) : null
          }
          onSubmit={handleCommit}
          onCancel={back}
        />
      ) : null}

      <TaskModal
        visible={sourceSheetOpen}
        title={strings.capture.review.sourceSheetTitle}
        onClose={() => setSourceSheetOpen(false)}
      >
        {capture.sourceUrl ? (
          <View style={[styles.evidenceBlock, { backgroundColor: tokens.background }]}>
            <AppText variant="caption" tone="secondary" style={styles.bold}>
              {strings.capture.review.sourceUrlLabel}
            </AppText>
            <AppText variant="secondary" tone="olive" selectable>
              {capture.sourceUrl}
            </AppText>
          </View>
        ) : null}

        {evidenceQuery.isPending && evidenceItems.length === 0 ? (
          <View style={styles.evidenceStateBox}>
            <ActivityIndicator size="small" color={tokens.oliveText} />
            <AppText variant="secondary" tone="secondary">
              {strings.capture.review.evidenceLoading}
            </AppText>
          </View>
        ) : evidenceQuery.isError && evidenceItems.length === 0 ? (
          <View style={styles.evidenceStateBox}>
            <AppText variant="secondary" tone="coral">
              {strings.capture.review.evidenceError}
            </AppText>
            <Button
              label={strings.capture.actions.retry}
              variant="secondary"
              onPress={() => void evidenceQuery.refetch()}
            />
          </View>
        ) : readableItems.length === 0 && mediaItems.length === 0 && technicalItems.length === 0 ? (
          <AppText variant="secondary" tone="secondary">
            {strings.capture.review.sourceSheetEmpty}
          </AppText>
        ) : (
          <>
            {/* 1. Readable text first (caption / transcript / user text) */}
            {readableItems.map((item) => (
              <View
                key={item.id}
                style={[styles.evidenceBlock, { backgroundColor: tokens.background }]}
              >
                <AppText variant="caption" tone="olive" style={styles.bold}>
                  {strings.capture.evidenceKinds[item.kind]}
                </AppText>
                <AppText variant="secondary" selectable>
                  {item.textContent}
                </AppText>
              </View>
            ))}

            {/* 2. Images & video keyframes uncropped with timestamps + tap-to-zoom */}
            {mediaItems.map((item) => (
              <EvidenceMediaCard key={item.id} item={item} api={api} onZoom={setZoomImage} />
            ))}

            {/* 3. Raw JSON-LD collapsed by default */}
            {technicalItems.length > 0 ? (
              <View style={[styles.evidenceBlock, { backgroundColor: tokens.background }]}>
                <Pressable
                  onPress={() => setTechnicalOpen((prev) => !prev)}
                  accessibilityRole="button"
                  style={styles.disclosureRow}
                >
                  <AppText variant="caption" tone="secondary" style={styles.bold}>
                    {technicalOpen
                      ? strings.capture.actions.hideTechnicalData
                      : strings.capture.actions.showTechnicalData}
                  </AppText>
                  <Icon
                    name={technicalOpen ? "chevronUp" : "chevronDown"}
                    size={16}
                    color={tokens.textSecondary}
                  />
                </Pressable>
                {technicalOpen
                  ? technicalItems.map((item) => (
                      <AppText key={item.id} variant="caption" tone="secondary" selectable>
                        {item.textContent}
                      </AppText>
                    ))
                  : null}
              </View>
            ) : null}
          </>
        )}
        {zoomImage ? (
          <ImageViewer
            source={api.assetImageSource(zoomImage.assetId)}
            label={zoomImage.label}
            thumbhash={zoomImage.thumbhash}
            onClose={() => setZoomImage(null)}
          />
        ) : null}
      </TaskModal>
    </>
  );
}

const styles = StyleSheet.create({
  bold: { fontWeight: "600" },
  flex1: { flex: 1 },
  recovery: { flexGrow: 1, justifyContent: "center", gap: 16, alignItems: "center" },
  alertBadge: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  center: { textAlign: "center" },
  recoveryButtons: {
    width: "100%",
    gap: 10,
    marginTop: 6,
  },
  disclosureRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 44,
    paddingHorizontal: 4,
  },
  accessoryWrap: { gap: 8 },
  sourceTrigger: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
  },
  sourceIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  sourceTextWrap: { flex: 1, gap: 2 },
  evidenceStateBox: {
    alignItems: "center",
    gap: 10,
    paddingVertical: 16,
  },
  evidenceBlock: {
    borderRadius: 16,
    padding: 14,
    gap: 8,
  },
  evidenceHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  timestampBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: radii.capsule,
  },
  evidenceImageWrap: {
    borderRadius: 12,
    overflow: "hidden",
  },
  evidenceContainImage: {
    width: "100%",
    height: 220,
  },
  evidenceFallback: {
    height: 120,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
});
