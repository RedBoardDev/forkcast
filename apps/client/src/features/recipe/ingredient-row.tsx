import { StyleSheet, View } from "react-native";
import { strings } from "../../lib/strings";
import { AppText, Icon, QuantityChip, Tactile, useTokens } from "../../ui";
import type { IngredientGroup } from "./display";

interface Props {
  readonly row: IngredientGroup["rows"][number];
  readonly checked: boolean;
  readonly toggle: (key: string) => void;
}

export const IngredientRow = ({ row, checked, toggle }: Props) => {
  const t = useTokens();
  const detail = [row.note, row.optional ? strings.recipe.optional : null]
    .filter(Boolean)
    .join(" · ");
  return (
    <Tactile
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      onPress={() => toggle(row.key)}
      style={[styles.row, { borderBottomColor: t.hairline }]}
    >
      <View
        style={[
          styles.circle,
          {
            borderColor: checked ? t.olive : t.textSecondary,
            backgroundColor: checked ? t.olive : "transparent",
          },
        ]}
      >
        {checked ? <Icon name="check" size={18} color={t.onOlive} /> : null}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <AppText tone={checked ? "secondary" : "primary"} style={checked ? styles.strike : null}>
          {row.name}
        </AppText>
        {detail ? (
          <AppText variant="secondary" tone="secondary">
            {detail}
          </AppText>
        ) : null}
      </View>
      {row.quantity === null ? (
        <AppText variant="caption" tone="secondary" style={{ maxWidth: "32%", textAlign: "right" }}>
          {strings.recipe.toTaste}
        </AppText>
      ) : (
        <QuantityChip text={row.quantity} estimated={row.estimated} />
      )}
    </Tactile>
  );
};

const styles = StyleSheet.create({
  row: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  circle: {
    width: 25,
    height: 25,
    borderRadius: 13,
    borderWidth: 1.5,
    justifyContent: "center",
    alignItems: "center",
  },
  strike: { textDecorationLine: "line-through" },
});
