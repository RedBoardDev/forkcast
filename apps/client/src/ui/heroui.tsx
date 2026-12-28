import { Button as HeroButton } from "heroui-native/button";
import { Chip as HeroChip } from "heroui-native/chip";
import { Input } from "heroui-native/input";
import { Label } from "heroui-native/label";
import { ListGroup } from "heroui-native/list-group";
import { TextField as HeroTextField } from "heroui-native/text-field";
import type { ReactNode } from "react";
import type { TextInputProps } from "react-native";
import { feedback } from "./feedback";
import { Icon, type IconName } from "./icons";
import { useTokens } from "./tokens";

export interface ButtonProps {
  readonly label: string;
  readonly icon?: IconName;
  readonly onPress: () => void;
  readonly variant?: "primary" | "secondary" | "tertiary";
  readonly disabled?: boolean;
  readonly accessibilityLabel?: string;
}

export const Button = ({
  label,
  icon,
  onPress,
  variant = "primary",
  disabled = false,
  accessibilityLabel,
}: ButtonProps) => {
  const t = useTokens();
  const primary = variant === "primary";
  const color = disabled ? t.textSecondary : primary ? t.onOlive : t.oliveText;
  return (
    <HeroButton
      variant={variant === "tertiary" ? "ghost" : variant}
      size={primary ? "lg" : "md"}
      isDisabled={disabled}
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={() => {
        feedback(primary ? "light" : "selection");
        onPress();
      }}
      style={{
        maxWidth: "100%",
        minHeight: primary ? 52 : 44,
        height: "auto",
        paddingHorizontal: variant === "tertiary" ? 8 : 16,
        paddingVertical: 11,
        gap: 8,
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
      {icon ? <Icon name={icon} size={21} color={color} /> : null}
      <HeroButton.Label
        style={{
          color,
          flexShrink: 1,
          textAlign: "center",
          fontWeight: "600",
          fontSize: primary ? 17 : 16,
          lineHeight: 22,
        }}
      >
        {label}
      </HeroButton.Label>
    </HeroButton>
  );
};

export interface ChipProps {
  readonly label: string;
  readonly tone?: "accent" | "default" | "success" | "danger";
}

export const Chip = ({ label, tone = "default" }: ChipProps) => {
  const tokens = useTokens();
  const color = {
    accent: tokens.oliveText,
    default: tokens.text,
    success: tokens.mintText,
    danger: tokens.coralText,
  }[tone];
  const backgroundColor = {
    accent: tokens.oliveTint,
    default: tokens.background,
    success: tokens.mintTint,
    danger: tokens.coralTint,
  }[tone];
  return (
    <HeroChip style={{ backgroundColor, maxWidth: "100%" }} variant="soft" color={tone} size="sm">
      <HeroChip.Label style={{ color, flexShrink: 1 }} numberOfLines={1}>
        {label}
      </HeroChip.Label>
    </HeroChip>
  );
};

export interface ListRowProps {
  readonly title: string;
  readonly description?: string;
  readonly accessibilityHint?: string;
  readonly onPress?: () => void;
  readonly leading?: ReactNode;
  readonly trailing?: ReactNode;
}

export const ListGroupBox = ({ children }: { readonly children: ReactNode }) => {
  const t = useTokens();
  return (
    <ListGroup
      style={{ padding: 0, borderRadius: 22, backgroundColor: t.card, overflow: "hidden" }}
    >
      {children}
    </ListGroup>
  );
};

export const ListRow = ({
  title,
  description,
  onPress,
  leading,
  trailing,
  accessibilityHint,
}: ListRowProps) => {
  const t = useTokens();
  return (
    <ListGroup.Item
      accessibilityRole={onPress ? "button" : "text"}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => ({
        minHeight: 54,
        paddingHorizontal: 16,
        paddingVertical: 10,
        gap: 12,
        backgroundColor: pressed ? t.subtle : "transparent",
      })}
    >
      {leading ? <ListGroup.ItemPrefix>{leading}</ListGroup.ItemPrefix> : null}
      <ListGroup.ItemContent style={{ minWidth: 0, gap: 2 }}>
        <ListGroup.ItemTitle style={{ color: t.text, fontSize: 17, lineHeight: 22 }}>
          {title}
        </ListGroup.ItemTitle>
        {description ? (
          <ListGroup.ItemDescription
            style={{ color: t.textSecondary, fontSize: 15, lineHeight: 20 }}
          >
            {description}
          </ListGroup.ItemDescription>
        ) : null}
      </ListGroup.ItemContent>
      {trailing ? <ListGroup.ItemSuffix>{trailing}</ListGroup.ItemSuffix> : null}
    </ListGroup.Item>
  );
};

export interface TextFieldProps
  extends Pick<
    TextInputProps,
    | "autoCapitalize"
    | "textContentType"
    | "submitBehavior"
    | "autoCorrect"
    | "keyboardType"
    | "inputMode"
    | "onSubmitEditing"
    | "returnKeyType"
    | "editable"
  > {
  readonly label: string;
  readonly value: string;
  readonly onChangeText: (text: string) => void;
  readonly placeholder?: string;
}

export const TextField = ({
  label,
  value,
  onChangeText,
  placeholder,
  ...input
}: TextFieldProps) => (
  <HeroTextField>
    <Label>{label}</Label>
    <Input
      accessibilityLabel={label}
      className="min-h-12 rounded-2xl text-[17px]"
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      {...input}
    />
  </HeroTextField>
);
