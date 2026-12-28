import type { ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { strings } from "../lib/strings";
import { useFieldVisibility } from "./field-visibility";
import { AppText, GlassIconButton } from "./primitives";
import { useTokens } from "./tokens";

interface PageProps {
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly footer?: ReactNode;
  readonly children: ReactNode;
  readonly onClose: () => void;
}

export function TaskScreen({ title, subtitle, footer, children, onClose }: PageProps) {
  const t = useTokens();
  const fields = useFieldVisibility();
  return (
    <SafeAreaView
      style={[styles.fill, { backgroundColor: t.background }]}
      onAccessibilityEscape={onClose}
    >
      <KeyboardAvoidingView
        style={styles.page}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={[styles.nav, { borderBottomColor: t.hairline }]}>
          <GlassIconButton
            plain
            icon="chevronLeft"
            color={t.oliveText}
            label={strings.capture.actions.back}
            onPress={onClose}
          />
          <Text
            accessibilityRole="header"
            numberOfLines={2}
            style={[styles.title, { color: t.text }]}
          >
            {title}
          </Text>
          <View style={styles.balance} />
        </View>
        <ScrollView
          {...fields}
          style={styles.fill}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
          contentContainerStyle={styles.body}
        >
          {subtitle ? (
            <AppText variant="secondary" tone="secondary">
              {subtitle}
            </AppText>
          ) : null}
          {children}
        </ScrollView>
        {footer ? <View style={[styles.dock, { borderColor: t.hairline }]}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function TaskModal({
  visible,
  onDismiss,
  ...props
}: PageProps & { readonly visible: boolean; readonly onDismiss?: (() => void) | undefined }) {
  return (
    <Modal
      visible={visible}
      presentationStyle="fullScreen"
      supportedOrientations={["portrait", "landscape"]}
      animationType="fade"
      onRequestClose={props.onClose}
      onDismiss={onDismiss}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <SafeAreaProvider>
        <TaskScreen {...props} />
      </SafeAreaProvider>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: { flex: 1, width: "100%", maxWidth: 680, alignSelf: "center" },
  nav: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { flex: 1, textAlign: "center", fontSize: 17, fontWeight: "600", letterSpacing: -0.25 },
  balance: { width: 44 },
  body: { flexGrow: 1, paddingHorizontal: 18, paddingTop: 20, paddingBottom: 24, gap: 18 },
  dock: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 18,
    paddingVertical: 10,
    gap: 8,
  },
});
