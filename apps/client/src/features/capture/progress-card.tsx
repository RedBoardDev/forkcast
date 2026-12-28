import { CAPTURE_STATUSES, type CaptureStatus } from "@forkcast/core/contracts";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { strings } from "../../lib/strings";
import { AppText, Button, Icon, useTokens } from "../../ui";

interface StageDef {
  readonly id: "send" | "acquire" | "convert" | "ready";
  readonly label: string;
}

const STAGES: readonly StageDef[] = [
  { id: "send", label: strings.capture.progress.stageSend },
  { id: "acquire", label: strings.capture.progress.stageAcquire },
  { id: "convert", label: strings.capture.progress.stageConvert },
  { id: "ready", label: strings.capture.statuses.draft_ready },
];

const activeStageIndex = (status: CaptureStatus | "uploading"): number => {
  switch (status) {
    case "uploading":
    case CAPTURE_STATUSES.QUEUED:
      return 0;
    case CAPTURE_STATUSES.ACQUIRING:
      return 1;
    case CAPTURE_STATUSES.CONVERTING:
      return 2;
    case CAPTURE_STATUSES.DRAFT_READY:
      return 3;
    default:
      return 1;
  }
};

export interface CaptureProgressCardProps {
  readonly status: CaptureStatus | "uploading";
  readonly sourcePreview?: string | null;
  readonly pollError?: boolean;
  readonly onRetryPoll?: () => void;
  readonly onContinueInBackground?: () => void;
}

export const CaptureProgressCard = ({
  status,
  sourcePreview,
  pollError = false,
  onRetryPoll,
  onContinueInBackground,
}: CaptureProgressCardProps) => {
  const tokens = useTokens();
  const currentIdx = activeStageIndex(status);

  return (
    <View style={styles.content}>
      <AppText variant="recipeTitle" style={styles.center}>
        {pollError ? strings.capture.progress.pollErrorTitle : strings.capture.progress.title}
      </AppText>
      <AppText variant="secondary" tone={pollError ? "coral" : "secondary"} style={styles.center}>
        {pollError ? strings.capture.progress.pollErrorBody : strings.capture.progress.subtitle}
      </AppText>

      {sourcePreview ? (
        <View style={[styles.previewPill, { backgroundColor: tokens.card }]}>
          <Icon name="fileText" size={23} color={tokens.oliveText} />
          <AppText variant="secondary" numberOfLines={2} style={{ flex: 1 }}>
            {sourcePreview}
          </AppText>
        </View>
      ) : null}

      <View style={styles.stagesList}>
        <View
          style={styles.track}
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: STAGES.length, now: currentIdx + 1 }}
        >
          {STAGES.map((stage, idx) => (
            <View
              key={stage.id}
              style={{
                flex: 1,
                height: 5,
                borderRadius: 4,
                backgroundColor: idx <= currentIdx ? tokens.mint : tokens.hairline,
              }}
            />
          ))}
        </View>
        {STAGES.map((stage, idx) => (
          <View key={stage.id} style={styles.stage}>
            {idx === currentIdx && !pollError ? (
              <ActivityIndicator size="small" color={tokens.mintText} />
            ) : (
              <Icon
                name={idx === currentIdx ? "alertCircle" : idx < currentIdx ? "check" : "clock"}
                size={20}
                color={
                  idx === currentIdx
                    ? tokens.coralText
                    : idx < currentIdx
                      ? tokens.mintText
                      : tokens.textSecondary
                }
              />
            )}
            <AppText
              tone={idx === currentIdx ? "primary" : "secondary"}
              style={{ flex: 1, fontWeight: idx === currentIdx ? "600" : "400" }}
            >
              {status === "queued" && idx === currentIdx
                ? strings.capture.statuses.queued
                : stage.label}
            </AppText>
          </View>
        ))}
      </View>
      {pollError && onRetryPoll ? (
        <Button label={strings.capture.actions.retry} onPress={onRetryPoll} />
      ) : (
        <AppText variant="caption" tone="secondary" style={styles.center}>
          {strings.capture.progress.autoOpenHint}
        </AppText>
      )}

      {onContinueInBackground ? (
        <Button
          icon="inbox"
          label={strings.capture.actions.background}
          variant={pollError ? "tertiary" : "primary"}
          onPress={onContinueInBackground}
        />
      ) : null}
    </View>
  );
};

export const OfflineQueuedCard = ({
  error,
  onViewDrafts,
  onClose,
}: {
  readonly error?: string | undefined;
  readonly onViewDrafts: () => void;
  readonly onClose: () => void;
}) => {
  const tokens = useTokens();
  return (
    <View style={styles.content}>
      <View style={[styles.spinnerBadge, { backgroundColor: tokens.estimatedTint }]}>
        <Icon name="cloudOff" size={30} color={tokens.estimatedText} />
      </View>
      <AppText variant="recipeTitle" style={styles.center}>
        {error ? strings.capture.toast.savedInDrafts : strings.capture.forms.offlineSavedTitle}
      </AppText>
      <AppText variant="secondary" tone="secondary" style={styles.center}>
        {error ?? strings.capture.forms.offlineSavedBody}
      </AppText>
      <View style={styles.actionsRow}>
        <Button label={strings.capture.actions.viewDrafts} onPress={onViewDrafts} />
        <Button label={strings.capture.actions.close} variant="tertiary" onPress={onClose} />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 8,
    paddingVertical: 16,
    gap: 14,
    alignItems: "center",
  },
  spinnerBadge: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  center: {
    textAlign: "center",
  },
  previewPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    width: "100%",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
  },
  stagesList: {
    width: "100%",
    gap: 8,
    marginVertical: 4,
  },
  track: { width: "100%", flexDirection: "row", gap: 6 },
  stage: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 38 },
  actionsRow: {
    alignSelf: "stretch",
    gap: 4,
    marginTop: 10,
  },
});
