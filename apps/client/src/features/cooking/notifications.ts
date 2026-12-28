import { Platform } from "react-native";
import { strings } from "../../lib/strings";

interface NotificationsModule {
  requestPermissionsAsync: () => Promise<{ status: string }>;
  getPermissionsAsync: () => Promise<{ status: string }>;
  scheduleNotificationAsync: (request: {
    content: { title: string; body: string; sound?: boolean };
    trigger: { type: unknown; seconds: number; channelId?: string };
  }) => Promise<string>;
  cancelScheduledNotificationAsync: (id: string) => Promise<void>;
  setNotificationChannelAsync?: (
    id: string,
    channel: { name: string; importance: number },
  ) => Promise<unknown>;
  SchedulableTriggerInputTypes?: { TIME_INTERVAL: unknown };
  AndroidImportance?: { HIGH: number };
}

const loadNotifications = (): NotificationsModule | null => {
  if (Platform.OS === "web") return null;
  try {
    return require("expo-notifications") as NotificationsModule;
  } catch {
    return null;
  }
};

export const scheduleTimerNotification = async (
  endsAtMs: number,
  label: string,
  recipeTitle: string,
): Promise<string | null> => {
  const mod = loadNotifications();
  if (mod === null || endsAtMs <= Date.now()) return null;
  try {
    if (Platform.OS === "android" && mod.setNotificationChannelAsync && mod.AndroidImportance) {
      await mod.setNotificationChannelAsync("timers", {
        name: strings.cooking.timersTitle,
        importance: mod.AndroidImportance.HIGH,
      });
    }

    const existing = await mod.getPermissionsAsync();
    let status = existing.status;
    if (status !== "granted") {
      const requested = await mod.requestPermissionsAsync();
      status = requested.status;
    }
    if (status !== "granted") return null;

    const seconds = Math.ceil((endsAtMs - Date.now()) / 1000);
    if (seconds <= 0) return null;
    return await mod.scheduleNotificationAsync({
      content: {
        title: strings.cooking.timerNotificationTitle,
        body: strings.cooking.timerNotificationBody(label, recipeTitle),
        sound: true,
      },
      trigger: {
        type: mod.SchedulableTriggerInputTypes?.TIME_INTERVAL ?? "timeInterval",
        seconds,
        ...(Platform.OS === "android" ? { channelId: "timers" } : {}),
      },
    });
  } catch {
    return null;
  }
};

export const cancelTimerNotification = async (notificationId: string | null): Promise<void> => {
  if (notificationId === null) return;
  const mod = loadNotifications();
  if (mod === null) return;
  try {
    await mod.cancelScheduledNotificationAsync(notificationId);
  } catch {
    // Ignore cancellation failures when already fired or dismissed.
  }
};
