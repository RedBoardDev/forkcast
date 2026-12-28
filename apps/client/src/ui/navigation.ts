import { Platform } from "react-native";

/** Native header with an iOS large title over the content background. */
export const largeTitleOptions = () =>
  ({
    headerLargeTitle: true,
    headerTransparent: Platform.OS === "ios",
    headerBlurEffect: "systemMaterial",
    headerLargeTitleShadowVisible: false,
    headerShadowVisible: false,
  }) as const;
