import "../global.css";
import type { ReactNode } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";

export const UiProvider = ({ children }: { readonly children: ReactNode }) => (
  <GestureHandlerRootView style={{ flex: 1 }}>{children}</GestureHandlerRootView>
);
