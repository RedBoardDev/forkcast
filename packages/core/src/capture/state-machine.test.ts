import { describe, expect, it } from "vitest";
import { CAPTURE_STATUSES } from "../contracts/capture";
import {
  ALLOWED_CAPTURE_TRANSITIONS,
  canTransitionCapture,
  isActionableCaptureStatus,
  isTerminalCaptureStatus,
} from "./state-machine";

describe("capture state machine", () => {
  it("covers every CaptureStatus in the transition map", () => {
    const statuses = Object.values(CAPTURE_STATUSES);
    expect(Object.keys(ALLOWED_CAPTURE_TRANSITIONS).sort()).toEqual([...statuses].sort());
  });

  it("requires acquisition and conversion before a draft and only commits editable states", () => {
    const statuses = Object.values(CAPTURE_STATUSES);
    for (const from of statuses) {
      for (const to of statuses) {
        const expected =
          (to === "acquiring" && from === "queued") ||
          (to === "converting" && from === "acquiring") ||
          (to === "draft_ready" && from === "converting") ||
          (to === "needs_input" && ["acquiring", "converting"].includes(from)) ||
          (to === "failed" && ["queued", "acquiring", "converting"].includes(from)) ||
          ((to === "queued" || to === "committed") &&
            ["failed", "needs_input", "draft_ready"].includes(from)) ||
          (to === "discarded" && !["committed", "discarded"].includes(from));
        expect(canTransitionCapture(from, to), `${from} → ${to}`).toBe(expected);
      }
    }
  });

  it("identifies terminal and actionable statuses accurately", () => {
    expect(isTerminalCaptureStatus("committed")).toBe(true);
    expect(isTerminalCaptureStatus("discarded")).toBe(true);
    expect(isTerminalCaptureStatus("failed")).toBe(false);

    expect(isActionableCaptureStatus("draft_ready")).toBe(true);
    expect(isActionableCaptureStatus("needs_input")).toBe(true);
    expect(isActionableCaptureStatus("failed")).toBe(true);
    expect(isActionableCaptureStatus("queued")).toBe(false);
    expect(isActionableCaptureStatus("committed")).toBe(false);
  });
});
