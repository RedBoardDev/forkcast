import { PermissionStatus } from "expo";
import {
  getPermissionsAsync,
  requestPermissionsAsync,
  scheduleNotificationAsync,
} from "expo-notifications";
import { scheduleTimerNotification } from "./notifications";

jest.mock("expo-notifications", () => ({
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(async () => "scheduled"),
  SchedulableTriggerInputTypes: { TIME_INTERVAL: "timeInterval" },
}));

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

it("uses the absolute deadline after permission prompts", async () => {
  const now = jest.spyOn(Date, "now").mockReturnValue(1000);
  jest.mocked(getPermissionsAsync).mockImplementationOnce(async () => {
    now.mockReturnValue(4000);
    return { status: PermissionStatus.GRANTED, granted: true, canAskAgain: true, expires: "never" };
  });
  expect(await scheduleTimerNotification(10000, "Soupe", "Potage")).toBe("scheduled");
  expect(scheduleNotificationAsync).toHaveBeenCalledWith(
    expect.objectContaining({ trigger: expect.objectContaining({ seconds: 6 }) }),
  );
});

it("skips an alert if the countdown expired during permission handling", async () => {
  const now = jest.spyOn(Date, "now").mockReturnValue(1000);
  jest.mocked(getPermissionsAsync).mockImplementationOnce(async () => {
    now.mockReturnValue(20000);
    return { status: PermissionStatus.GRANTED, granted: true, canAskAgain: true, expires: "never" };
  });
  expect(await scheduleTimerNotification(10000, "Soupe", "Potage")).toBeNull();
  expect(requestPermissionsAsync).not.toHaveBeenCalled();
  expect(scheduleNotificationAsync).not.toHaveBeenCalled();
});
