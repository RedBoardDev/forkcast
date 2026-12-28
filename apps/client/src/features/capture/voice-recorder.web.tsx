import { CAPTURE_INPUT_KINDS } from "@forkcast/core/contracts";
import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { useSession } from "../../lib/api/session";
import { strings } from "../../lib/strings";
import { AppText, Button } from "../../ui";
import { CaptureFrame } from "./frame";
import { enqueueCapture } from "./outbox";
import { useCaptureSubmission } from "./submission";
import { LanguagePicker, VoiceNote } from "./voice-controls";

import { MAX_VOICE_BYTES, type VoiceLanguageHint } from "./voice-state";
export const VoiceRecorderScreen = () => {
  const { state: sessionState } = useSession();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const submittingRef = useRef(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [languageHint, setLanguageHint] = useState<VoiceLanguageHint>("auto");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const { progress, publish } = useCaptureSubmission(
    selectedFile !== null || Boolean(note.trim()),
    sending,
    selectedFile?.name ?? strings.capture.voice.title,
  );

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (file !== null && file.size > MAX_VOICE_BYTES) {
      setSelectedFile(null);
      setErrorText(strings.errors.CAPTURE_TOO_LARGE);
      return;
    }
    setSelectedFile(file);
    setErrorText(null);
  };

  const handleSend = async () => {
    if (selectedFile === null || submittingRef.current) return;
    if (selectedFile.size > MAX_VOICE_BYTES) {
      setErrorText(strings.errors.CAPTURE_TOO_LARGE);
      return;
    }
    submittingRef.current = true;
    setSending(true);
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
            uri: selectedFile.name,
            mimeType: selectedFile.type || "audio/mp4",
            filename: selectedFile.name || "dictation.m4a",
            role: "audio",
            blob: selectedFile,
          },
        ],
      });

      const failure = await publish(entry);
      if (failure === null) return;
      setErrorText(failure);
    } catch {
      setErrorText(strings.errors.generic);
    } finally {
      submittingRef.current = false;
      setSending(false);
    }
  };

  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!selectedFile) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(selectedFile);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [selectedFile]);
  const copy = strings.capture.voice;
  return (
    <CaptureFrame
      title={copy.webTitle}
      subtitle={copy.webBody}
      progress={progress}
      footer={
        <Button
          label={sending ? strings.capture.forms.sending : copy.send}
          onPress={handleSend}
          disabled={sending || selectedFile === null}
        />
      }
    >
      <LanguagePicker language={languageHint} setLanguage={setLanguageHint} disabled={sending} />
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*"
        onChange={handleFileChange}
        style={{ display: "none" }}
      />
      <Button
        label={copy.webPickFile}
        disabled={sending}
        variant="secondary"
        onPress={() => fileInputRef.current?.click()}
      />
      {selectedFile ? (
        <AppText tone="olive" variant="secondary">
          {copy.webSelectedFile(selectedFile.name)}
        </AppText>
      ) : null}
      {preview ? (
        // biome-ignore lint/a11y/useMediaCaption: A local recording has no transcript before upload.
        <audio controls src={preview} aria-label={copy.playPreview} style={{ width: "100%" }} />
      ) : null}
      {errorText ? <AppText tone="coral">{errorText}</AppText> : null}
      <VoiceNote note={note} setNote={setNote} disabled={sending} />
    </CaptureFrame>
  );
};
