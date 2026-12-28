import { strings } from "../../lib/strings";

export const MAX_VOICE_BYTES = 25 * 1024 * 1024;
export const MAX_VOICE_DURATION_MS = 10 * 60 * 1000;
export const LANGUAGE_OPTIONS = [
  { value: "auto", label: strings.capture.voice.auto },
  { value: "fr", label: strings.capture.voice.fr },
  { value: "en", label: strings.capture.voice.en },
] as const;
export type VoiceLanguageHint = (typeof LANGUAGE_OPTIONS)[number]["value"];

export const meterPercent = (db: number | undefined): number => {
  if (db === undefined || !Number.isFinite(db)) return 0;
  return Math.round(Math.max(0, Math.min(1, (db + 60) / 60)) * 100);
};

export const recordingError = (duration: number, size: number | null) => {
  if (!Number.isFinite(duration) || duration < 500 || size === 0)
    return strings.capture.voice.tooShort;
  if (duration > MAX_VOICE_DURATION_MS + 1000 || (size !== null && size > MAX_VOICE_BYTES))
    return strings.errors.CAPTURE_TOO_LARGE;
  return null;
};
