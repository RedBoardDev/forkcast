import type { ReactNode } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { ButtonProps, ChipProps, ListRowProps, TextFieldProps } from "./heroui";
import { Icon } from "./icons";
import { type, useTokens } from "./tokens";

export function Button({
  label,
  icon,
  variant = "primary",
  onPress,
  disabled = false,
  accessibilityLabel,
}: ButtonProps) {
  const t = useTokens();
  const primary = variant === "primary";
  const color = disabled ? t.textSecondary : primary ? t.onOlive : t.oliveText;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      accessibilityLabel={accessibilityLabel ?? label}
      disabled={disabled}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        maxWidth: "100%",
        minHeight: primary ? 52 : 44,
        paddingVertical: 10,
        paddingHorizontal: variant === "tertiary" ? 8 : 16,
        borderRadius: 999,
        backgroundColor: disabled
          ? t.subtle
          : primary
            ? t.olive
            : variant === "secondary"
              ? t.oliveTint
              : "transparent",
      }}
    >
      {icon ? <Icon name={icon} color={color} size={21} /> : null}
      <Text style={[type.body, { color, fontWeight: "600", flexShrink: 1, textAlign: "center" }]}>
        {label}
      </Text>
    </Pressable>
  );
}

export function Chip({ label, tone = "default" }: ChipProps) {
  const t = useTokens();
  const color = { accent: t.oliveText, danger: t.coralText, success: t.mintText, default: t.text }[
    tone
  ];
  const backgroundColor = {
    accent: t.oliveTint,
    danger: t.coralTint,
    success: t.mintTint,
    default: t.subtle,
  }[tone];
  return (
    <Text
      style={[
        type.secondary,
        { color, backgroundColor, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 4 },
      ]}
    >
      {label}
    </Text>
  );
}

export function ListGroupBox({ children }: { readonly children: ReactNode }) {
  const t = useTokens();
  return (
    <View style={{ backgroundColor: t.card, borderRadius: 22, overflow: "hidden" }}>
      {children}
    </View>
  );
}

export function ListRow({
  title,
  description,
  onPress,
  leading,
  trailing,
  accessibilityHint,
}: ListRowProps) {
  const t = useTokens();
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : "text"}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      disabled={!onPress}
      style={{
        minHeight: 54,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 10,
        paddingHorizontal: 16,
      }}
    >
      {leading}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[type.body, { color: t.text }]}>{title}</Text>
        {description ? (
          <Text style={[type.secondary, { color: t.textSecondary }]}>{description}</Text>
        ) : null}
      </View>
      {trailing}
    </Pressable>
  );
}

export function TextField({ label, ...input }: TextFieldProps) {
  const t = useTokens();
  return (
    <View style={{ gap: 6 }}>
      <Text style={[type.secondary, { color: t.text, fontWeight: "600" }]}>{label}</Text>
      <TextInput
        {...input}
        accessibilityLabel={label}
        placeholderTextColor={t.textSecondary}
        style={[
          type.body,
          { color: t.text, backgroundColor: t.card, minHeight: 50, borderRadius: 16, padding: 14 },
        ]}
      />
    </View>
  );
}
