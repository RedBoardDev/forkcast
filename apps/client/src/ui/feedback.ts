import * as Haptics from "expo-haptics";
import { Platform } from "react-native";
import { usePreferences } from "../lib/preferences";

export const feedback = (kind: "selection" | "light" | "medium" | "success" | "error") => {
  if (Platform.OS === "web" || !usePreferences.getState().haptics) return;
  const pulse = () => {
    switch (kind) {
      case "selection":
        return Haptics.selectionAsync();
      case "light":
      case "medium":
        return Haptics.impactAsync(
          kind === "light" ? Haptics.ImpactFeedbackStyle.Light : Haptics.ImpactFeedbackStyle.Medium,
        );
      case "success":
      case "error":
        return Haptics.notificationAsync(
          kind === "success"
            ? Haptics.NotificationFeedbackType.Success
            : Haptics.NotificationFeedbackType.Error,
        );
    }
  };
  void Promise.resolve()
    .then(pulse)
    .catch(() => undefined);
};
