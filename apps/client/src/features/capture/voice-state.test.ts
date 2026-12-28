import { strings } from "../../lib/strings";
import {
  MAX_VOICE_BYTES,
  MAX_VOICE_DURATION_MS,
  meterPercent,
  recordingError,
} from "./voice-state";

it("maps microphone levels to a finite bounded meter", () => {
  expect([undefined, Number.NaN, Number.NEGATIVE_INFINITY, -80, -30, 1].map(meterPercent)).toEqual([
    0, 0, 0, 0, 50, 100,
  ]);
});

it("checks actual duration and file size independently at the recording boundaries", () => {
  expect(recordingError(490, null)).toBe(strings.capture.voice.tooShort);
  expect(recordingError(6000, 0)).toBe(strings.capture.voice.tooShort);
  expect(recordingError(6000, null)).toBeNull();
  expect(recordingError(MAX_VOICE_DURATION_MS + 200, MAX_VOICE_BYTES)).toBeNull();
  expect(recordingError(MAX_VOICE_DURATION_MS + 2000, 100)).toBe(strings.errors.CAPTURE_TOO_LARGE);
  expect(recordingError(500, MAX_VOICE_BYTES + 1)).toBe(strings.errors.CAPTURE_TOO_LARGE);
});
