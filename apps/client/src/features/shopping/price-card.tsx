import type { StorePrice } from "@forkcast/core/contracts";
import type { ShoppingItem } from "@forkcast/core/domain";
import { StyleSheet, View } from "react-native";
import { AppText, Icon, radii, Tactile, useTokens } from "../../ui";
import { shoppingCopy as copy } from "./copy";
import { money, origin, packLabel, quantity, stale } from "./display";

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  choice: { gap: 5, padding: 15, borderRadius: radii.tile, borderWidth: 1 },
  bold: { fontWeight: "600" },
  fill: { flex: 1 },
});

export const PriceCard = ({
  price,
  active,
  onPress,
  quote,
}: {
  price: StorePrice;
  active: boolean;
  onPress: () => void;
  quote: ShoppingItem | undefined;
}) => {
  const t = useTokens();
  return (
    <Tactile
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[
        styles.choice,
        {
          borderColor: active ? t.oliveText : t.hairline,
          backgroundColor: active ? t.oliveTint : t.card,
        },
      ]}
    >
      <View style={styles.row}>
        <AppText style={[styles.bold, styles.fill]}>{price.name}</AppText>
        {active ? <Icon name="check" color={t.oliveText} /> : null}
      </View>
      <AppText tone="olive" variant="secondary" style={styles.bold}>
        {packLabel(price)}
      </AppText>
      {quote && quote.costCents !== null && quote.purchaseCents !== null ? (
        <AppText variant="caption">
          {copy.pricePair(money(quote.costCents), money(quote.purchaseCents))}
          {quote.surplus ? ` · Reste ${quantity(quote.surplus, quote.unit)}` : ""}
        </AppText>
      ) : (
        <AppText variant="caption" tone="secondary">
          {copy.conversion}
        </AppText>
      )}
      <AppText variant="caption" tone="secondary">
        {origin(price)}
        {stale(price) ? " · À actualiser" : ""}
      </AppText>
      {price.depositCents > 0 ? (
        <AppText variant="caption" tone="secondary">
          {copy.deposit(money(price.depositCents))}
        </AppText>
      ) : null}
    </Tactile>
  );
};
