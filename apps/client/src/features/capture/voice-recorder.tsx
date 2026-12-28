import { CAPTURE_INPUT_KINDS } from "@forkcast/core/contracts";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import { File as ExpoFile } from "expo-file-system";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, AppState, Linking, StyleSheet, Text, View } from "react-native";
import { useSession } from "../../lib/api/session";
import { strings } from "../../lib/strings";
import { AppText, Button, Icon, Tactile, useTokens } from "../../ui";
import { feedback } from "../../ui/feedback";
import { CaptureFrame } from "./frame";
import { enqueueCapture } from "./outbox";
import { useCaptureSubmission } from "./submission";
import { LanguagePicker, VoiceMeter, VoiceNote } from "./voice-controls";

type RecorderPhase =
  | "idle"
  | "preparing"
  | "recording"
  | "paused"
  | "stopping"
  | "preview"
  | "submitting";

import { formatMegabytes } from "./media-capture";
import {
  MAX_VOICE_BYTES,
  MAX_VOICE_DURATION_MS,
  meterPercent,
  recordingError,
  type VoiceLanguageHint,
} from "./voice-state";

const recordingOptions = { ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true };
const formatClock = (millis: number): string => {
  const totalSec = Math.max(0, Math.floor(millis / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
};

const normalizeFileUri = (uri: string): string =>
  /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(uri)
    ? uri
    : `file://${uri.startsWith("/") ? "" : "/"}${uri}`;

const readAudioSizeBytes = (uri: string): number | null => {
  try {
    const file = new ExpoFile(normalizeFileUri(uri));
    return typeof file.size === "number" && Number.isFinite(file.size) ? file.size : null;
  } catch {
    return null;
  }
};

export const VoiceRecorderScreen = () => {
  const { state: sessionState } = useSession();

  const tokens = useTokens();

  const recorder = useAudioRecorder(recordingOptions);
  const recorderState = useAudioRecorderState(recorder, 200);

  const [phase, setPhase] = useState<RecorderPhase>("idle");
  const phaseRef = useRef<RecorderPhase>("idle");
  const submittingRef = useRef(false);
  const mountedRef = useRef(true);
  const recorderRef = useRef(recorder);
  recorderRef.current = recorder;

  const setPhaseSync = useCallback((next: RecorderPhase) => {
    phaseRef.current = next;
    if (mountedRef.current) setPhase(next);
  }, []);

  const [recordedUri, setRecordedUri] = useState<string | null>(null);
  const [recordedDurationMs, setRecordedDurationMs] = useState(0);
  const [recordedBytes, setRecordedBytes] = useState<number | null>(null);
  const [languageHint, setLanguageHint] = useState<VoiceLanguageHint>("auto");
  const [note, setNote] = useState("");
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const player = useAudioPlayer(recordedUri);
  const playerStatus = useAudioPlayerStatus(player);

  const { progress, publish } = useCaptureSubmission(
    phase !== "idle" || Boolean(note.trim()),
    phase === "submitting" || phase === "stopping",
    note.trim() || strings.capture.voice.title,
  );

  const restorePlaybackAudioMode = useCallback(async () => {
    try {
      await setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
      });
    } catch {
      // Best-effort audio session reset.
    }
  }, []);

  // Ensure active recording and audio session mode are cleaned up on unmount.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const activePhase = phaseRef.current;
      if (activePhase === "paused" || activePhase === "recording" || activePhase === "preparing") {
        void (async () => {
          try {
            await recorderRef.current.stop();
          } catch {
            // Ignore stop failure on teardown.
          } finally {
            await restorePlaybackAudioMode();
          }
        })();
      }
    };
  }, [restorePlaybackAudioMode]);

  const handleStopRecording = useCallback(async () => {
    if (phaseRef.current !== "recording" && phaseRef.current !== "paused") return;
    setPhaseSync("stopping");

    let shouldRestorePhase: RecorderPhase = "idle";

    try {
      // Native stop resets the duration counter. Read milliseconds while the recorder is still live.
      const before = recorder.getStatus();
      const postDuration = Math.max(before.durationMillis, recorderState.durationMillis);
      const activeUri = before.url ?? recorder.uri ?? recorderState.url;
      await recorder.stop();
      if (!mountedRef.current) return;
      const uri = recorder.uri ?? activeUri;
      if (!uri) {
        setErrorText(strings.capture.voice.recordError);
        return;
      }
      const fileSize = readAudioSizeBytes(uri);
      const error = recordingError(postDuration, fileSize);
      if (error) {
        setErrorText(error);
        return;
      }
      feedback("success");
      setRecordedUri(uri);
      setRecordedDurationMs(postDuration);
      setRecordedBytes(fileSize);

      shouldRestorePhase = "preview";
    } catch {
      if (mountedRef.current) {
        setErrorText(strings.capture.voice.recordError);
      }
      shouldRestorePhase = recordedUri !== null ? "preview" : "idle";
    } finally {
      await restorePlaybackAudioMode();
      setPhaseSync(shouldRestorePhase);
    }
  }, [
    recordedUri,
    recorder,
    recorderState.durationMillis,
    recorderState.url,
    restorePlaybackAudioMode,
    setPhaseSync,
  ]);

  const stopRef = useRef(handleStopRecording);
  stopRef.current = handleStopRecording;
  useEffect(() => {
    const listener = AppState.addEventListener("change", (next) => {
      if (
        next === "background" &&
        (phaseRef.current === "recording" || phaseRef.current === "paused")
      ) {
        setErrorText(strings.capture.voice.interrupted);
        void stopRef.current();
      }
    });
    return () => listener.remove();
  }, []);

  const observedRecording = useRef(false);
  useEffect(() => {
    if (phase !== "recording") return;
    if (recorderState.isRecording) observedRecording.current = true;
    if (
      recorderState.durationMillis >= MAX_VOICE_DURATION_MS ||
      recorderState.fileSize >= MAX_VOICE_BYTES
    ) {
      void handleStopRecording();
    } else if (
      observedRecording.current &&
      (!recorderState.isRecording || recorderState.mediaServicesDidReset)
    ) {
      setErrorText(strings.capture.voice.interrupted);
      void handleStopRecording();
    }
  }, [phase, recorderState, handleStopRecording]);

  const togglePause = () => {
    try {
      if (phaseRef.current === "recording") {
        recorder.pause();
        setPhaseSync("paused");
      } else if (phaseRef.current === "paused") {
        observedRecording.current = false;
        recorder.record();
        setPhaseSync("recording");
      }
      feedback("selection");
    } catch {
      setErrorText(strings.capture.voice.recordError);
    }
  };

  const handleStartRecording = async () => {
    // Only allow starting a new recording from idle (prevents double-taps and overwriting a take).
    if (phaseRef.current !== "idle") return;
    setPhaseSync("preparing");
    setErrorText(null);
    setPermissionDenied(false);

    let enteredRecording = false;
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!mountedRef.current) return;
      if (!permission.granted) {
        setPermissionDenied(true);
        return;
      }
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });
      await recorder.prepareToRecordAsync();
      if (!mountedRef.current) return;
      if (AppState.currentState === "background") return;
      observedRecording.current = false;
      recorder.record();
      enteredRecording = true;
      setRecordedUri(null);
      setRecordedDurationMs(0);
      setRecordedBytes(null);
      setPhaseSync("recording");
      feedback("medium");
    } catch {
      if (mountedRef.current) {
        setErrorText(strings.capture.voice.recordError);
      }
    } finally {
      if (!enteredRecording) {
        await restorePlaybackAudioMode();
        setPhaseSync(recordedUri !== null ? "preview" : "idle");
      }
    }
  };

  const handleTogglePlayback = async () => {
    if (phaseRef.current !== "preview" || recordedUri === null) return;
    if (playerStatus.playing) {
      player.pause();
      return;
    }
    if (
      playerStatus.didJustFinish ||
      (playerStatus.duration > 0 && playerStatus.currentTime >= playerStatus.duration - 0.1)
    ) {
      await player.seekTo(0);
    }
    player.play();
  };

  const handleRetake = () => {
    if (phaseRef.current !== "preview") return;
    if (playerStatus.playing) player.pause();
    setRecordedUri(null);
    setRecordedDurationMs(0);
    setRecordedBytes(null);
    setErrorText(null);
    setPhaseSync("idle");
  };

  const handleSend = async () => {
    if (submittingRef.current || phaseRef.current !== "preview" || recordedUri === null) return;
    if (recordedBytes !== null && recordedBytes > MAX_VOICE_BYTES) {
      setErrorText(strings.errors.CAPTURE_TOO_LARGE);
      return;
    }
    submittingRef.current = true;
    if (playerStatus.playing) player.pause();
    setPhaseSync("submitting");
    setErrorText(null);

    const instanceId = sessionState.status === "paired" ? sessionState.session.instanceId : null;
    const trimmedNote = note.trim();

    try {
      const entry = await enqueueCapture({
        instanceId,
        meta: {
          v: 1,
          inputKind: CAPTURE_INPUT_KINDS.AUDIO,
          intent: "extract",
          ...(languageHint !== "auto" ? { localeHint: languageHint } : {}),
          ...(trimmedNote !== "" ? { note: trimmedNote } : {}),
        },
        files: [
          {
            uri: recordedUri,
            mimeType: "audio/mp4",
            filename: "dictation.m4a",
            role: "audio",
          },
        ],
      });

      const failure = await publish(entry);
      if (failure === null) return;
      setErrorText(failure);
      setPhaseSync("preview");
    } catch {
      setErrorText(strings.errors.generic);
      setPhaseSync("preview");
    } finally {
      submittingRef.current = false;
    }
  };

  const isRecording = phase === "recording" || phase === "paused";
  const size = formatMegabytes(isRecording ? recorderState.fileSize : recordedBytes);
  const level = phase === "paused" ? 0 : meterPercent(recorderState.metering);
  const isBusy = phase === "preparing" || phase === "stopping" || phase === "submitting";
  const isPreview = (phase === "preview" || phase === "submitting") && recordedUri !== null;
  const elapsedMs = isRecording ? recorderState.durationMillis : recordedDurationMs;

  const handleStagePress = () => {
    if (isRecording) {
      void handleStopRecording();
    } else if (phase === "idle") {
      void handleStartRecording();
    } else if (phase === "preview") {
      void handleTogglePlayback();
    }
  };

  const copy = strings.capture.voice;
  const action = isRecording
    ? copy.stopRecord
    : isPreview
      ? playerStatus.playing
        ? copy.pausePreview
        : copy.playPreview
      : copy.startRecord;
  const color = isRecording ? tokens.coral : tokens.olive;
  return (
    <CaptureFrame
      title={copy.title}
      subtitle={copy.subtitle}
      progress={progress}
      footer={
        isPreview ? (
          <Button
            label={isBusy ? strings.capture.forms.sending : copy.send}
            disabled={isBusy}
            onPress={handleSend}
          />
        ) : null
      }
    >
      <LanguagePicker language={languageHint} setLanguage={setLanguageHint} disabled={isBusy} />
      {permissionDenied ? (
        <View style={[styles.alert, { backgroundColor: tokens.coralTint }]}>
          <AppText tone="coral" style={{ fontWeight: "600" }}>
            {copy.permissionDeniedTitle}
          </AppText>
          <AppText variant="secondary" tone="coral">
            {copy.permissionDeniedBody}
          </AppText>
          <Button
            label={copy.openSettings}
            onPress={() =>
              void Linking.openSettings().catch(() => setErrorText(copy.settingsError))
            }
          />
        </View>
      ) : null}
      {errorText ? (
        <AppText tone="coral" variant="secondary">
          {errorText}
        </AppText>
      ) : null}
      <View style={styles.stage}>
        <Text
          style={[styles.clock, { color: phase === "recording" ? tokens.coralText : tokens.text }]}
        >
          {formatClock(
            isPreview && playerStatus.playing ? playerStatus.currentTime * 1000 : elapsedMs,
          )}
        </Text>
        <VoiceMeter
          key={phase === "idle" ? "idle" : "take"}
          level={isRecording ? level : 0}
          elapsed={elapsedMs}
          live={phase === "recording"}
        />
        <AppText variant="secondary" tone="secondary" style={styles.hint}>
          {phase === "paused"
            ? copy.paused
            : isRecording
              ? copy.recordingHint
              : isPreview
                ? copy.recordedHint
                : copy.idleHint}
        </AppText>
        <View
          style={[
            styles.ring,
            { backgroundColor: isRecording ? tokens.coralTint : tokens.oliveTint },
          ]}
        >
          <Tactile
            pulse={false}
            onPress={handleStagePress}
            disabled={isBusy}
            accessibilityLabel={action}
            style={[styles.control, { backgroundColor: color }]}
          >
            {isBusy ? (
              <ActivityIndicator color={isRecording ? tokens.onCoral : tokens.onOlive} />
            ) : (
              <Icon
                name={
                  isRecording
                    ? "stop"
                    : isPreview
                      ? playerStatus.playing
                        ? "pause"
                        : "play"
                      : "mic"
                }
                color={isRecording ? tokens.onCoral : tokens.onOlive}
                size={46}
              />
            )}
          </Tactile>
        </View>
        {isRecording ? (
          <Tactile
            pulse={false}
            onPress={togglePause}
            style={[styles.secondary, { backgroundColor: tokens.card }]}
          >
            <Icon name={phase === "paused" ? "play" : "pause"} color={tokens.oliveText} size={21} />
            <AppText tone="olive">{phase === "paused" ? copy.resume : copy.pause}</AppText>
          </Tactile>
        ) : isPreview ? (
          <Tactile
            style={styles.secondary}
            disabled={isBusy}
            onPress={() =>
              Alert.alert(copy.discardTake, undefined, [
                { text: strings.library.cancel, style: "cancel" },
                { text: copy.retake, style: "destructive", onPress: handleRetake },
              ])
            }
          >
            <Icon name="rotateCcw" size={18} color={tokens.oliveText} />
            <AppText tone="olive">{copy.retake}</AppText>
          </Tactile>
        ) : null}
        {size ? (
          <AppText variant="caption" tone="secondary">
            {copy.size(size)}
          </AppText>
        ) : null}
      </View>
      {isPreview ? <VoiceNote note={note} setNote={setNote} disabled={isBusy} /> : null}
    </CaptureFrame>
  );
};
const styles = StyleSheet.create({
  stage: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
    paddingVertical: 14,
  },
  clock: { fontSize: 64, letterSpacing: -2, fontWeight: "300", fontVariant: ["tabular-nums"] },
  hint: { textAlign: "center", maxWidth: 300, minHeight: 44 },
  ring: { padding: 10, borderRadius: 64 },
  control: {
    width: 94,
    height: 94,
    borderRadius: 47,
    alignItems: "center",
    justifyContent: "center",
  },
  secondary: {
    minHeight: 50,
    paddingHorizontal: 18,
    borderRadius: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  alert: { gap: 10, padding: 16, borderRadius: 18 },
});
