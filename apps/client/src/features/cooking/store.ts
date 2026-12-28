import { remainingSeconds } from "@forkcast/core/domain";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { kvStorage } from "../../lib/storage/kv";

export interface CookingTimer {
  readonly id: string;
  readonly stepIndex: number;
  readonly label: string;
  readonly totalSec: number;
  readonly endsAtMs: number | null;
  readonly pausedRemainingSec: number | null;
  readonly status: "running" | "paused" | "done";
  readonly notificationId: string | null;
  readonly alertUnavailable?: boolean;
}

interface CookingState {
  readonly recipeId: string | null;
  readonly step: number;
  readonly servings: number | null;
  readonly checkedKeys: readonly string[];
  readonly muted: boolean;
  readonly timers: readonly CookingTimer[];
  readonly startSession: (
    recipeId: string,
    servings: number | null,
    initialStep?: number,
    prepared?: readonly string[],
  ) => void;
  readonly setStep: (step: number) => void;
  readonly toggleChecked: (key: string) => void;
  readonly toggleMuted: () => void;
  readonly addTimer: (timer: {
    readonly id: string;
    readonly stepIndex: number;
    readonly label: string;
    readonly totalSec: number;
    readonly nowMs: number;
    readonly notificationId: string | null;
  }) => void;
  readonly pauseTimer: (id: string, nowMs: number) => void;
  readonly resumeTimer: (id: string, nowMs: number, notificationId: string | null) => void;
  readonly adjustTimer: (id: string, action: "extend" | "reset", nowMs: number) => void;
  readonly dismissTimer: (id: string) => void;
  readonly reconcileTimers: (nowMs: number) => readonly CookingTimer[];
  readonly clearSession: () => void;
}

export const useCookingStore = create<CookingState>()(
  persist(
    (set, get) => ({
      recipeId: null,
      step: 0,
      servings: null,
      checkedKeys: [],
      muted: false,
      timers: [],

      startSession: (recipeId, servings, initialStep, prepared = []) => {
        const current = get();
        if (current.recipeId === recipeId) {
          set({
            servings,
            ...(initialStep === undefined ? {} : { step: initialStep }),
          });
          return;
        }
        set({
          recipeId,
          servings,
          step: initialStep ?? 0,
          checkedKeys: prepared,
          timers: [],
        });
      },

      setStep: (step) => set({ step: Math.max(0, step) }),

      toggleChecked: (key) =>
        set((state) => ({
          checkedKeys: state.checkedKeys.includes(key)
            ? state.checkedKeys.filter((item) => item !== key)
            : [...state.checkedKeys, key],
        })),

      toggleMuted: () =>
        set((state) => ({
          muted: !state.muted,
          timers: state.timers.map((timer) => ({
            ...timer,
            notificationId: null,
            alertUnavailable: false,
          })),
        })),

      addTimer: ({ id, stepIndex, label, totalSec, nowMs, notificationId }) =>
        set((state) => ({
          timers: [
            ...state.timers,
            {
              id,
              stepIndex,
              label,
              totalSec,
              endsAtMs: nowMs + totalSec * 1000,
              pausedRemainingSec: null,
              status: "running",
              notificationId,
            },
          ],
        })),

      pauseTimer: (id, nowMs) =>
        set((state) => ({
          timers: state.timers.map((timer) => {
            if (timer.id !== id || timer.status !== "running" || timer.endsAtMs === null) {
              return timer;
            }
            const remaining = remainingSeconds(timer.endsAtMs, nowMs);
            if (remaining <= 0) {
              return {
                ...timer,
                status: "done",
                endsAtMs: null,
                pausedRemainingSec: 0,
                notificationId: null,
              };
            }
            return {
              ...timer,
              status: "paused",
              endsAtMs: null,
              pausedRemainingSec: remaining,
              notificationId: null,
            };
          }),
        })),

      resumeTimer: (id, nowMs, notificationId) =>
        set((state) => ({
          timers: state.timers.map((timer) => {
            if (timer.id !== id || timer.status !== "paused" || timer.pausedRemainingSec === null) {
              return timer;
            }
            return {
              ...timer,
              status: "running",
              endsAtMs: nowMs + timer.pausedRemainingSec * 1000,
              pausedRemainingSec: null,
              notificationId,
            };
          }),
        })),

      adjustTimer: (id, action, nowMs) =>
        set((state) => ({
          timers: state.timers.map((timer) => {
            if (timer.id !== id) return timer;
            const paused = timer.status === "paused";
            const remaining =
              action === "reset" ? timer.totalSec : timerRemainingSeconds(timer, nowMs) + 60;
            const deadline =
              action === "extend" && timer.endsAtMs !== null && timer.endsAtMs > nowMs
                ? timer.endsAtMs + 60_000
                : nowMs + remaining * 1000;
            return {
              ...timer,
              status: paused ? "paused" : "running",
              endsAtMs: paused ? null : deadline,
              pausedRemainingSec: paused ? remaining : null,
              notificationId: null,
            };
          }),
        })),
      dismissTimer: (id) =>
        set((state) => ({
          timers: state.timers.filter((timer) => timer.id !== id),
        })),

      reconcileTimers: (nowMs) => {
        const current = get().timers;
        const newlyDone: CookingTimer[] = [];
        let changed = false;
        const next = current.map((timer) => {
          if (timer.status !== "running" || timer.endsAtMs === null) return timer;
          if (remainingSeconds(timer.endsAtMs, nowMs) > 0) return timer;
          changed = true;
          const finished: CookingTimer = {
            ...timer,
            status: "done",
            endsAtMs: null,
            pausedRemainingSec: 0,
            notificationId: null,
          };
          newlyDone.push(finished);
          return finished;
        });
        if (changed) set({ timers: next });
        return newlyDone;
      },

      clearSession: () =>
        set({
          recipeId: null,
          step: 0,
          servings: null,
          checkedKeys: [],
          timers: [],
        }),
    }),
    {
      name: "forkcast:cooking-session:v1",
      storage: createJSONStorage(() => kvStorage),
      partialize: (state) => ({
        recipeId: state.recipeId,
        step: state.step,
        servings: state.servings,
        checkedKeys: state.checkedKeys,
        muted: state.muted,
        timers: state.timers,
      }),
    },
  ),
);

export const timerRemainingSeconds = (timer: CookingTimer, nowMs: number): number => {
  if (timer.status === "done") return 0;
  if (timer.status === "paused") return timer.pausedRemainingSec ?? 0;
  if (timer.endsAtMs === null) return 0;
  return remainingSeconds(timer.endsAtMs, nowMs);
};
