import { CAPTURE_REASON_CODES, captureSummarySchema } from "@forkcast/core/contracts";
import { strings } from "../../lib/strings";
import {
  countDrafts,
  draftActivity,
  localizeWorkerWarning,
  mergeCapturePages,
  resolveRecoveryPlan,
} from "./queries";
import { classifyCaptureSubmitOutcome } from "./submit-outcome";

describe("resolveRecoveryPlan", () => {
  it("leads with open_duplicate when DUPLICATE_URL has a duplicateRecipeId", () => {
    const plan = resolveRecoveryPlan(
      CAPTURE_REASON_CODES.DUPLICATE_URL,
      "0193a000-0000-7000-8000-000000000123",
    );
    expect(plan.primary).toBe("open_duplicate");
    expect(plan.secondary).toEqual(["retry_duplicate"]);
  });

  it("falls back to retry_duplicate when DUPLICATE_URL has no duplicateRecipeId", () => {
    const plan = resolveRecoveryPlan(CAPTURE_REASON_CODES.DUPLICATE_URL, null);
    expect(plan.primary).toBe("retry_duplicate");
  });

  it("leads with paste_text for LOGIN_WALL and INSUFFICIENT_CONTENT", () => {
    expect(resolveRecoveryPlan(CAPTURE_REASON_CODES.LOGIN_WALL, null).primary).toBe("paste_text");
    expect(resolveRecoveryPlan(CAPTURE_REASON_CODES.INSUFFICIENT_CONTENT, null).primary).toBe(
      "paste_text",
    );
  });

  it("offers manual entry when a provider is disabled", () => {
    expect(resolveRecoveryPlan(CAPTURE_REASON_CODES.AI_UNCONFIGURED, null).primary).toBe("manual");
    expect(resolveRecoveryPlan(CAPTURE_REASON_CODES.ASR_UNCONFIGURED, null).primary).toBe("manual");
  });

  it("allows retrying an older import with a retired reason", () => {
    const reason = captureSummarySchema.shape.reasonCode.parse("BUDGET_REACHED");
    expect(reason).toBe(CAPTURE_REASON_CODES.EXTRACTION_FAILED);
    expect(resolveRecoveryPlan(reason, null).secondary).toContain("retry");
  });
});

describe("localizeWorkerWarning", () => {
  it("translates known English worker and verifier warnings into French", () => {
    expect(
      localizeWorkerWarning(
        "Multiple recipes were found on this page; imported the primary recipe.",
      ),
    ).toBe(strings.capture.review.localizedWarnings.multipleRecipes);

    expect(
      localizeWorkerWarning(
        "Audio track transcription failed; recipe was extracted from video keyframes only.",
      ),
    ).toBe(strings.capture.review.localizedWarnings.audioTranscriptionFailed);

    expect(
      localizeWorkerWarning(
        "3 ingredient quantities were not explicitly confirmed in the source and marked as estimated.",
      ),
    ).toBe(strings.capture.review.localizedWarnings.estimatedQuantities(3));
  });
});

describe("classifyCaptureSubmitOutcome", () => {
  it("never misreports a 413/422 dead rejection as offline_queued", () => {
    const outcome = classifyCaptureSubmitOutcome({
      entryId: "cap-1",
      instanceId: "inst-1",
      isDurableOffline: true,
      drainResult: { sentIds: [], failedIds: ["cap-1"], deadIds: ["cap-1"], authFailed: false },
      deadErrorCode: "CAPTURE_TOO_LARGE",
    });
    expect(outcome).toEqual({
      kind: "rejected",
      message: strings.errors.CAPTURE_TOO_LARGE,
    });
  });

  it("distinguishes native durable offline from web non-durable retryable failure", () => {
    const nativeOutcome = classifyCaptureSubmitOutcome({
      entryId: "cap-2",
      instanceId: "inst-1",
      isDurableOffline: true,
      drainResult: { sentIds: [], failedIds: ["cap-2"], deadIds: [], authFailed: false },
    });
    expect(nativeOutcome).toEqual({ kind: "offline_queued", captureId: "cap-2" });

    const webOutcome = classifyCaptureSubmitOutcome({
      entryId: "cap-2",
      instanceId: "inst-1",
      isDurableOffline: false,
      drainResult: { sentIds: [], failedIds: ["cap-2"], deadIds: [], authFailed: false },
    });
    expect(webOutcome).toEqual({
      kind: "web_retryable",
      message: strings.capture.forms.webOfflineError,
    });
  });

  it("reports sent and auth_required states accurately", () => {
    expect(
      classifyCaptureSubmitOutcome({
        entryId: "cap-3",
        instanceId: "inst-1",
        isDurableOffline: true,
        drainResult: { sentIds: ["cap-3"], failedIds: [], deadIds: [], authFailed: false },
      }),
    ).toEqual({ kind: "sent", captureId: "cap-3" });

    expect(
      classifyCaptureSubmitOutcome({
        entryId: "cap-4",
        instanceId: "inst-1",
        isDurableOffline: true,
        drainResult: { sentIds: [], failedIds: ["cap-4"], deadIds: [], authFailed: true },
      }),
    ).toEqual({ kind: "auth_required", message: strings.errors.UNAUTHENTICATED });
  });
});

it("counts processing, actionable and local drafts once across page and upload boundaries", () => {
  const processing = { id: "p", status: "queued" } as const;
  const ready = { id: "r", status: "draft_ready" } as const;
  const server = mergeCapturePages([
    { items: [processing, ready], actionableCount: 2 },
    { items: [ready], actionableCount: 1 },
  ]);
  expect(server.items).toEqual([processing, ready]);
  expect(countDrafts([{ id: "r" }, { id: "local" }], server)).toBe(4);
  expect(countDrafts([{ id: "local" }])).toBe(1);
});

it("uses the entry receipt when another drain wins a race", () => {
  const input = {
    entryId: "mine",
    instanceId: "home",
    isDurableOffline: false,
    drainResult: { sentIds: [], failedIds: [], deadIds: [], authFailed: false },
  };
  expect(
    classifyCaptureSubmitOutcome({
      ...input,
      receipt: { id: "mine", status: "sent", lastErrorCode: null },
    }),
  ).toEqual({ kind: "sent", captureId: "mine" });
  expect(
    classifyCaptureSubmitOutcome({
      ...input,
      receipt: { id: "other", status: "sent", lastErrorCode: null },
    }).kind,
  ).toBe("web_retryable");
  expect(
    classifyCaptureSubmitOutcome({
      ...input,
      receipt: { id: "mine", status: "dead", lastErrorCode: "CAPTURE_TOO_LARGE" },
    }),
  ).toEqual({ kind: "rejected", message: strings.errors.CAPTURE_TOO_LARGE });
});

it("shows only the authoritative draft state during local-to-server handoff", () => {
  const pending = { id: "draft", status: "retrying", lastErrorCode: "NETWORK" } as const;
  expect(draftActivity([pending], [])).toBe("offline");
  expect(draftActivity([{ ...pending, lastErrorCode: "RATE_LIMITED" }], [])).toBe("queued");
  expect(draftActivity([pending], [{ id: "draft", status: "queued" }])).toBe("queued");
  expect(draftActivity([pending], [{ id: "draft", status: "converting" }])).toBe("processing");
  expect(
    draftActivity([{ ...pending, status: "dead" }], [{ id: "draft", status: "draft_ready" }]),
  ).toBe("ready");
  expect(
    draftActivity(
      [],
      [
        { id: "second", status: "failed" },
        { id: "draft", status: "draft_ready" },
      ],
    ),
  ).toBe("attention");
});
