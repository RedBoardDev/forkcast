import { Children, isValidElement, type ReactNode } from "react";
import { Alert, Platform, Pressable, StyleSheet, Switch, View } from "react-native";
import { AppText, Icon, type IconName, useTokens } from "../../ui";

export const confirmAction = (title: string, body: string, action: string, confirm: () => void) => {
  if (Platform.OS === "web") {
    if (globalThis.confirm?.([title, body].join("\n"))) confirm();
    return;
  }
  Alert.alert(title, body, [
    { text: "Annuler", style: "cancel" },
    { text: action, style: "destructive", onPress: confirm },
  ]);
};

export function Group({
  title,
  children,
  note,
}: {
  title: string;
  children: ReactNode;
  note?: string;
}) {
  const t = useTokens();
  return (
    <View style={styles.group}>
      <AppText variant="secondary" style={styles.label} tone="secondary">
        {title}
      </AppText>
      <View style={[styles.block, { backgroundColor: t.card }]}>
        {Children.toArray(children).map((child, i) => (
          <View key={isValidElement(child) ? child.key : i}>
            {i > 0 ? <View style={[styles.rule, { backgroundColor: t.hairline }]} /> : null}
            {child}
          </View>
        ))}
      </View>
      {note ? (
        <AppText variant="caption" tone="secondary" style={styles.note}>
          {note}
        </AppText>
      ) : null}
    </View>
  );
}

type Color = "olive" | "mint" | "coral" | "mustard";
export function SymbolBox({
  icon,
  color = "olive",
}: {
  icon: IconName;
  color?: Color | undefined;
}) {
  const t = useTokens();
  return (
    <View style={[styles.box, { backgroundColor: t[`${color}Tint`] }]}>
      <Icon name={icon} color={t[`${color}Text`]} size={20} />
    </View>
  );
}

type RowProps = {
  icon: IconName;
  title: string;
  description?: string | undefined;
  color?: Color | undefined;
  destructive?: boolean;
};
export function Row({
  title,
  description,
  icon,
  color,
  destructive,
  onPress,
  value,
  accessory,
  disabled = false,
  hint,
}: RowProps & {
  onPress: () => void;
  value?: string;
  accessory?: IconName | null;
  disabled?: boolean;
  hint?: string;
}) {
  const t = useTokens();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={hint}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: t.subtle }]}
    >
      <SymbolBox icon={icon} color={destructive ? "coral" : color} />
      <View style={styles.content}>
        <AppText tone={destructive ? "coral" : "primary"}>{title}</AppText>
        {description ? (
          <AppText tone="secondary" variant="caption">
            {description}
          </AppText>
        ) : null}
      </View>
      {value ? (
        <AppText
          variant="secondary"
          tone="secondary"
          style={{ maxWidth: "44%", textAlign: "right" }}
        >
          {value}
        </AppText>
      ) : null}
      {accessory !== null ? (
        <Icon
          name={accessory ?? "chevronRight"}
          size={accessory ? 20 : 17}
          color={t.textSecondary}
        />
      ) : null}
    </Pressable>
  );
}

export function Toggle({
  title,
  description,
  icon,
  color,
  value,
  onChange,
}: RowProps & { value: boolean; onChange: (value: boolean) => void }) {
  const t = useTokens();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      accessibilityLabel={title}
      accessibilityHint={description}
      onPress={() => onChange(!value)}
      style={styles.row}
    >
      <SymbolBox icon={icon} color={color} />
      <View style={styles.content}>
        <AppText>{title}</AppText>
        {description ? (
          <AppText variant="caption" tone="secondary">
            {description}
          </AppText>
        ) : null}
      </View>
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Switch value={value} accessible={false} trackColor={{ true: t.mint, false: t.hairline }} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8 },
  label: { fontWeight: "600", paddingHorizontal: 10 },
  note: { paddingHorizontal: 10 },
  block: { borderRadius: 22, overflow: "hidden" },
  rule: { height: StyleSheet.hairlineWidth, marginLeft: 58 },
  box: { width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingHorizontal: 14,
    minHeight: 58,
    paddingVertical: 11,
  },
  content: { flex: 1, minWidth: 0, gap: 2 },
});
