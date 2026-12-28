import { cancelTimerNotification, scheduleTimerNotification } from "./notifications";
import { useCookingStore } from "./store";
import { changeTimers, startTimer } from "./timers";

jest.mock("./notifications", () => ({
  scheduleTimerNotification: jest.fn(),
  cancelTimerNotification: jest.fn(),
}));

const state = useCookingStore.getState;

beforeEach(() => {
  jest.resetAllMocks();
  useCookingStore.setState({ muted: false });
  state().clearSession();
  state().startSession("recipe", 2);
  jest.mocked(scheduleTimerNotification).mockResolvedValue("alert");
});
afterEach(() => jest.restoreAllMocks());

it("starts immediately and cancels an alert returned after a pause", async () => {
  const pending = Promise.withResolvers<string>();
  jest.mocked(scheduleTimerNotification).mockReturnValueOnce(pending.promise);
  startTimer("Soup", 0, 300, "5 min");
  const timer = state().timers[0];
  if (!timer) throw new Error("Missing timer");
  expect(timer.status).toBe("running");
  changeTimers("Soup", (s) => s.pauseTimer(timer.id, Date.now()));
  pending.resolve("late");
  await pending.promise;
  expect(state().timers[0]).toMatchObject({ status: "paused", notificationId: null });
  expect(cancelTimerNotification).toHaveBeenCalledWith("late");
});

it("reschedules only the edited timer, extends precisely and keeps the original reset duration", async () => {
  jest.spyOn(Date, "now").mockReturnValue(1000);
  startTimer("Soup", 0, 300, "5 min");
  startTimer("Soup", 1, 60, "1 min");
  await Promise.resolve();
  const timer = state().timers[0];
  if (!timer) throw new Error("Missing timer");
  changeTimers("Soup", (s) => s.adjustTimer(timer.id, "extend", 1555));
  expect(state().timers[0]?.endsAtMs).toBe(361000);
  expect(cancelTimerNotification).toHaveBeenCalledTimes(1);
  expect(scheduleTimerNotification).toHaveBeenCalledTimes(3);
  changeTimers("Soup", (s) => s.pauseTimer(timer.id, 2000));
  changeTimers("Soup", (s) => s.adjustTimer(timer.id, "extend", 3000));
  expect(state().timers[0]).toMatchObject({ status: "paused", pausedRemainingSec: 419 });
  changeTimers("Soup", (s) => s.adjustTimer(timer.id, "reset", 4000));
  expect(state().timers[0]).toMatchObject({ status: "paused", pausedRemainingSec: 300 });
  expect(state().timers[1]?.endsAtMs).toBe(61000);
});

it("silences running timers, restores alerts and cleans up on session switch", async () => {
  startTimer("Soup", 0, 300, "5 min");
  await Promise.resolve();
  changeTimers("Soup", (s) => s.toggleMuted());
  expect(cancelTimerNotification).toHaveBeenCalledWith("alert");
  expect(state().timers[0]?.notificationId).toBeNull();
  jest.mocked(scheduleTimerNotification).mockResolvedValueOnce("new");
  changeTimers("Soup", (s) => s.toggleMuted());
  await Promise.resolve();
  expect(state().timers[0]?.notificationId).toBe("new");
  changeTimers("Cake", (s) => s.startSession("cake", 2));
  expect(cancelTimerNotification).toHaveBeenCalledWith("new");
  expect(state().timers).toHaveLength(0);
});

it("keeps a visible countdown when local notifications are unavailable", async () => {
  jest.mocked(scheduleTimerNotification).mockResolvedValueOnce(null);
  startTimer("Soup", 0, 300, "5 min");
  await Promise.resolve();
  expect(state().timers[0]).toMatchObject({
    status: "running",
    notificationId: null,
    alertUnavailable: true,
  });
});
