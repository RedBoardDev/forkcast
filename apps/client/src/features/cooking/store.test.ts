import { timerRemainingSeconds, useCookingStore } from "./store";

describe("cooking session store", () => {
  beforeEach(() => {
    useCookingStore.getState().clearSession();
  });

  it("resets checked items and timers when switching recipes, preserves on same recipe", () => {
    const store = useCookingStore.getState();
    store.startSession("r1", 4);
    store.toggleChecked("line-1");
    store.setStep(2);

    store.startSession("r1", 6);
    expect(useCookingStore.getState().step).toBe(2);
    expect(useCookingStore.getState().servings).toBe(6);
    expect(useCookingStore.getState().checkedKeys).toEqual(["line-1"]);

    store.startSession("r2", 2);
    expect(useCookingStore.getState().step).toBe(0);
    expect(useCookingStore.getState().checkedKeys).toEqual([]);
  });

  it("imports the prep checklist once, keeping the cooking session on resume", () => {
    const store = useCookingStore.getState();
    store.startSession("pasta", null, 1, ["salt"]);
    store.toggleChecked("water");
    store.startSession("pasta", null, undefined, ["salt"]);
    expect(useCookingStore.getState()).toMatchObject({
      step: 1,
      checkedKeys: ["salt", "water"],
      servings: null,
    });
    store.startSession("soup", 2);
    expect(useCookingStore.getState().checkedKeys).toEqual([]);
  });
  it("tracks running timers via absolute endsAt, pauses, resumes and reconciles completion", () => {
    const t0 = 1_000_000;
    useCookingStore.getState().startSession("r1", 4);
    useCookingStore.getState().addTimer({
      id: "t1",
      stepIndex: 0,
      label: "10 min",
      totalSec: 600,
      nowMs: t0,
      notificationId: null,
    });

    const running = useCookingStore.getState().timers[0];
    expect(running).toBeDefined();
    if (running === undefined) return;
    expect(timerRemainingSeconds(running, t0 + 120_000)).toBe(480);

    useCookingStore.getState().pauseTimer("t1", t0 + 120_000);
    const paused = useCookingStore.getState().timers[0];
    expect(paused?.status).toBe("paused");
    expect(paused?.pausedRemainingSec).toBe(480);

    useCookingStore.getState().resumeTimer("t1", t0 + 200_000, null);
    const resumed = useCookingStore.getState().timers[0];
    expect(resumed?.status).toBe("running");
    expect(resumed?.endsAtMs).toBe(t0 + 200_000 + 480_000);

    const finished = useCookingStore.getState().reconcileTimers(t0 + 200_000 + 481_000);
    expect(finished).toHaveLength(1);
    expect(useCookingStore.getState().timers[0]?.status).toBe("done");
  });
});
