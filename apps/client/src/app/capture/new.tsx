import { isInstagramUrl } from "@forkcast/core/capture";
import {
  CAPTURE_INPUT_KINDS,
  CAPTURE_INTENTS,
  type CaptureMetaInput,
} from "@forkcast/core/contracts";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Keyboard, Platform, StyleSheet, TextInput, View } from "react-native";
import { CaptureFrame } from "../../features/capture/frame";
import { enqueueCapture } from "../../features/capture/outbox";
import { distillUrlOnDevice } from "../../features/capture/page-distill";
import { clearPaste, linkFields, pendingPaste } from "../../features/capture/paste";
import { captureAddress } from "../../features/capture/share-parser";
import { useCaptureSubmission } from "../../features/capture/submission";
import { useSession } from "../../lib/api/session";
import { readClipboardText } from "../../lib/clipboard";
import { strings } from "../../lib/strings";
import { AppText, Button, Icon, Tactile, useTokens } from "../../ui";

type CaptureFormKind = "url" | "text" | "prompt";

const parseKind = (raw: string | undefined): CaptureFormKind => {
  if (raw === "text" || raw === "prompt") return raw;
  return "url";
};

export default function NewCaptureScreen() {
  const { state: sessionState } = useSession();

  const tokens = useTokens();

  const params = useLocalSearchParams<{
    kind?: string;
    supersedesId?: string;
    initialUrl?: string;
    pasteId?: string;
  }>();

  const api = sessionState.status === "paired" ? sessionState.api : null;
  const { pasteId } = params;
  const [paste] = useState(() => (api && pasteId ? pendingPaste(api, pasteId) : undefined));
  useEffect(() => {
    if (api && pasteId) clearPaste(api, pasteId);
  }, [api, pasteId]);
  const kind = paste?.kind ?? parseKind(params.kind);
  const supersedesId =
    typeof params.supersedesId === "string" && params.supersedesId.trim() !== ""
      ? params.supersedesId.trim()
      : undefined;

  const submittingRef = useRef(false);
  const [link, setLink] = useState({
    url: paste?.url ?? params.initialUrl ?? "",
    note: paste?.note ?? "",
    overflow: false,
  });
  const { url: urlValue, note: noteValue } = link;
  const [textValue, setTextValue] = useState<string>(paste?.text ?? "");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sourcePreview, setSourcePreview] = useState<string | null>(null);

  const { progress, publish } = useCaptureSubmission(
    Boolean(textValue.trim() || noteValue.trim() || urlValue.trim() !== (params.initialUrl ?? "")),
    submitting,
    sourcePreview,
  );

  const [reading, setReading] = useState(false);
  const address = captureAddress(kind === "text" && paste?.url ? textValue : urlValue);
  const invalid = kind === "url" && urlValue.trim() !== "" && address === null;
  const updateLink = (raw: string, fromClipboard = false) => {
    setLink((current) => {
      if (fromClipboard && current.url) return current;
      const fields = linkFields(raw, current.note);
      return fields ? { ...fields, overflow: false } : { ...current, overflow: true };
    });
    setValidationError(null);
  };
  const pasteLink = async () => {
    try {
      const pasted = await readClipboardText();
      if (!pasted.trim()) {
        setValidationError(strings.capture.forms.pasteError);
        return;
      }
      if (submittingRef.current) return;
      if (kind === "url") return updateLink(pasted, true);
      if (pasted.length <= 100000) setTextValue((current) => current || pasted);
      else {
        setValidationError(strings.errors.CAPTURE_TOO_LARGE);
        return;
      }
      setValidationError(null);
    } catch {
      setValidationError(strings.capture.forms.pasteError);
    }
  };
  const title =
    kind === "url"
      ? strings.capture.forms.urlTitle
      : kind === "prompt"
        ? strings.capture.forms.promptTitle
        : supersedesId !== undefined
          ? strings.capture.forms.textSupersedeTitle
          : strings.capture.forms.textTitle;

  const subtitle =
    kind === "url"
      ? strings.capture.forms.urlSubtitle
      : kind === "prompt"
        ? strings.capture.forms.promptSubtitle
        : supersedesId !== undefined
          ? strings.capture.forms.textSupersedeSubtitle
          : strings.capture.forms.textSubtitle;

  const submitLabel =
    kind === "url"
      ? strings.capture.forms.submitUrl
      : kind === "prompt"
        ? strings.capture.forms.submitPrompt
        : strings.capture.forms.submitText;

  const handleSubmit = async () => {
    if (submittingRef.current || link.overflow) return;
    setValidationError(null);

    // Validate synchronously before acquiring the submission lock.
    const validUrlForKind = address;
    if (kind === "url") {
      if (validUrlForKind === null) {
        setValidationError(strings.capture.forms.urlInvalid);
        return;
      }
    } else if (kind === "prompt") {
      if (textValue.trim() === "") {
        setValidationError(strings.capture.forms.promptRequired);
        return;
      }
    } else if (textValue.trim() === "") {
      setValidationError(strings.capture.forms.textRequired);
      return;
    }

    // Lock synchronously BEFORE the first await (including distillUrlOnDevice) to stop double-taps.
    Keyboard.dismiss();
    submittingRef.current = true;
    setSubmitting(true);

    try {
      let meta: CaptureMetaInput;
      let preview: string;

      if (kind === "url" && validUrlForKind !== null) {
        const trimmedNote = noteValue.trim();
        setReading(Platform.OS !== "web");
        const distilled = await distillUrlOnDevice(validUrlForKind);
        setReading(false);
        meta = {
          v: 1,
          inputKind: CAPTURE_INPUT_KINDS.URL,
          intent: CAPTURE_INTENTS.EXTRACT,
          url: validUrlForKind,
          ...(trimmedNote !== "" ? { note: trimmedNote } : {}),
          ...(distilled !== null ? { page: distilled } : {}),
          ...(supersedesId !== undefined ? { supersedesId } : {}),
        };
        preview = validUrlForKind;
      } else if (kind === "prompt") {
        const trimmed = textValue.trim();
        meta = {
          v: 1,
          inputKind: CAPTURE_INPUT_KINDS.PROMPT,
          intent: CAPTURE_INTENTS.GENERATE,
          text: trimmed,
        };
        preview = trimmed;
      } else {
        const trimmed = textValue.trim();
        const validUrl = address;
        meta = {
          v: 1,
          inputKind: CAPTURE_INPUT_KINDS.TEXT,
          intent: CAPTURE_INTENTS.EXTRACT,
          text: trimmed,
          ...(validUrl !== null ? { url: validUrl } : {}),
          ...(supersedesId !== undefined ? { supersedesId } : {}),
        };
        preview = validUrl ?? trimmed;
      }

      setSourcePreview(preview);

      const instanceId = sessionState.status === "paired" ? sessionState.session.instanceId : null;
      const entry = await enqueueCapture({ instanceId, meta });

      const failure = await publish(entry);
      if (failure === null) return;
      setValidationError(failure);
    } catch {
      setValidationError(strings.errors.generic);
    } finally {
      submittingRef.current = false;
      setReading(false);
      setSubmitting(false);
    }
  };

  const primaryValue = kind === "url" ? urlValue : textValue;
  return (
    <CaptureFrame
      title={title}
      subtitle={paste ? "" : subtitle}
      progress={progress}
      footer={
        <>
          {link.overflow ? (
            <AppText variant="caption" tone="coral">
              {strings.capture.forms.longCaption}
            </AppText>
          ) : validationError && !invalid ? (
            <AppText variant="caption" tone="coral">
              {validationError}
            </AppText>
          ) : null}

          <Button
            icon={submitting ? "clock" : "inbox"}
            label={
              reading && address
                ? isInstagramUrl(address)
                  ? strings.capture.forms.readingReel
                  : strings.capture.forms.reading
                : submitting
                  ? strings.capture.forms.sending
                  : submitLabel
            }
            disabled={submitting || link.overflow || invalid || !primaryValue.trim()}
            onPress={() => void handleSubmit()}
          />
        </>
      }
    >
      <View style={styles.field}>
        <View style={styles.fieldHeader}>
          <AppText variant="secondary" style={[styles.bold, { flex: 1 }]}>
            {kind === "url"
              ? strings.capture.forms.urlLabel
              : kind === "prompt"
                ? strings.capture.forms.promptLabel
                : strings.capture.forms.textLabel}
          </AppText>
          {primaryValue === "" ? (
            <Tactile
              disabled={submitting}
              onPress={() => void pasteLink()}
              style={[styles.paste, { backgroundColor: tokens.oliveTint }]}
            >
              <Icon name="clipboard" color={tokens.oliveText} size={17} />
              <AppText variant="secondary" tone="olive" style={styles.bold}>
                {strings.capture.forms.paste}
              </AppText>
            </Tactile>
          ) : null}
        </View>
        {kind === "url" ? (
          <>
            <TextInput
              value={urlValue}
              accessibilityLabel={strings.capture.forms.urlLabel}
              autoFocus={!paste}
              returnKeyType="go"
              onSubmitEditing={() => void handleSubmit()}
              editable={!submitting}
              onChangeText={(value) => updateLink(value)}
              placeholder={strings.capture.forms.urlPlaceholder}
              placeholderTextColor={tokens.textSecondary}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              inputMode="url"
              style={[
                styles.singleInput,
                {
                  backgroundColor: tokens.card,
                  color: tokens.text,
                  borderColor: invalid ? tokens.coral : tokens.hairline,
                },
              ]}
            />
            {invalid ? (
              <AppText variant="caption" tone="coral">
                {strings.capture.forms.urlInvalid}
              </AppText>
            ) : address ? (
              <AppText variant="caption" tone="olive">
                {new URL(address).host}
              </AppText>
            ) : null}
            <View style={styles.field}>
              <AppText variant="caption" tone="secondary" style={styles.bold}>
                {strings.capture.forms.urlNoteLabel}
              </AppText>
              <TextInput
                accessibilityLabel={strings.capture.forms.urlNoteLabel}
                value={noteValue}
                editable={!submitting}
                maxLength={10000}
                onChangeText={(note) =>
                  setLink((current) => ({ ...current, note, overflow: false }))
                }
                placeholder={strings.capture.forms.urlNotePlaceholder}
                placeholderTextColor={tokens.textSecondary}
                multiline
                numberOfLines={4}
                textAlignVertical="top"
                style={[
                  styles.multilineInput,
                  {
                    backgroundColor: tokens.card,
                    color: tokens.text,
                    borderColor: tokens.hairline,
                  },
                ]}
              />
            </View>
          </>
        ) : (
          <>
            {address ? (
              <View style={[styles.preservedUrlBox, { backgroundColor: tokens.card }]}>
                <AppText variant="caption" tone="secondary" style={styles.bold}>
                  {strings.capture.review.sourceUrlLabel}
                </AppText>
                <AppText variant="caption" tone="olive" numberOfLines={2}>
                  {address}
                </AppText>
              </View>
            ) : null}

            <TextInput
              accessibilityLabel={
                kind === "prompt"
                  ? strings.capture.forms.promptLabel
                  : strings.capture.forms.textLabel
              }
              value={textValue}
              autoFocus={!paste}
              maxLength={100000}
              editable={!submitting}
              onChangeText={(next) => {
                setTextValue(next);
                if (validationError) setValidationError(null);
              }}
              placeholder={
                kind === "prompt"
                  ? strings.capture.forms.promptPlaceholder
                  : strings.capture.forms.textPlaceholder
              }
              placeholderTextColor={tokens.textSecondary}
              multiline
              numberOfLines={8}
              textAlignVertical="top"
              style={[
                styles.largeMultilineInput,
                {
                  backgroundColor: tokens.card,
                  color: tokens.text,
                  borderColor: validationError ? tokens.coral : tokens.hairline,
                },
              ]}
            />
          </>
        )}
      </View>
    </CaptureFrame>
  );
}
const styles = StyleSheet.create({
  bold: { fontWeight: "600" },
  fieldHeader: { flexDirection: "row", alignItems: "center", minHeight: 44, gap: 12 },
  paste: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 22,
  },
  field: { gap: 6 },
  singleInput: {
    minHeight: 56,
    borderRadius: 16,
    paddingHorizontal: 14,
    borderWidth: StyleSheet.hairlineWidth,
    fontSize: 17,
  },
  multilineInput: {
    minHeight: 110,
    borderRadius: 16,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    fontSize: 17,
  },
  largeMultilineInput: {
    minHeight: 220,
    borderRadius: 16,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    fontSize: 17,
  },
  preservedUrlBox: {
    borderRadius: 14,
    padding: 12,
    gap: 4,
  },
});
