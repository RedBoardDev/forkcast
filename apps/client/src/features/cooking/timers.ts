import { cancelTimerNotification, scheduleTimerNotification } from "./notifications";
import { type CookingTimer, useCookingStore } from "./store";

const attachNotification = async (timer: CookingTimer, title: string) => {
  if (timer.endsAtMs === null) return;
  const id = await scheduleTimerNotification(timer.endsAtMs, timer.label, title);

  const current = useCookingStore.getState();
  // A permission dialog can outlive a pause, reset or even the entire cooking session.
  if (current.muted || !current.timers.includes(timer)) {
    if (id !== null) await cancelTimerNotification(id);
    return;
  }
  useCookingStore.setState({
    timers: current.timers.map((t) =>
      t === timer ? { ...t, notificationId: id, alertUnavailable: id === null } : t,
    ),
  });
};

export const changeTimers = (
  title: string,
  change: (state: ReturnType<typeof useCookingStore.getState>) => void,
) => {
  const before = useCookingStore.getState();
  change(before);
  const after = useCookingStore.getState();
  for (const timer of before.timers) {
    if (timer.notificationId !== null && !after.timers.includes(timer))
      void cancelTimerNotification(timer.notificationId);
  }
  if (after.muted) return;
  for (const timer of after.timers) {
    if (timer.status === "running" && !before.timers.includes(timer))
      void attachNotification(timer, title);
  }
};

export const startTimer = (title: string, stepIndex: number, seconds: number, label: string) => {
  const nowMs = Date.now();
  changeTimers(title, (state) =>
    state.addTimer({
      id: `t-${nowMs}-${Math.random().toString(36).slice(2, 8)}`,
      stepIndex,
      label,
      totalSec: seconds,
      nowMs,
      notificationId: null,
    }),
  );
};
