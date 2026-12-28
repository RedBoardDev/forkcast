import "../global.css";
import { HeroUINativeProvider } from "heroui-native/provider";
import type { ReactNode } from "react";
import { StyleSheet } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";

export const UiProvider = ({ children }: { readonly children: ReactNode }) => (
  <GestureHandlerRootView style={styles.root}>
    <HeroUINativeProvider>{children}</HeroUINativeProvider>
  </GestureHandlerRootView>
);

const styles = StyleSheet.create({ root: { flex: 1 } });
