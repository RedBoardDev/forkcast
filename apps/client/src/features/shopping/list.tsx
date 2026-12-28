import type { ShoppingSnapshot, ShoppingStore } from "@forkcast/core/contracts";
import { purchaseIncrement } from "@forkcast/core/domain";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { AppText, Icon, radii, Tactile, useTokens } from "../../ui";
import { type BasketItem, type BasketSummary, type changeBasket, priceKey } from "./basket";
import { shoppingCopy as copy } from "./copy";
import { aisle, money, origin, quantity, stale } from "./display";
import { PriceEditor } from "./price-editor";
import { Suggestions } from "./suggestions";

const styles = StyleSheet.create({
  card: { borderRadius: radii.group, padding: 17, gap: 12 },
  columns: { flexDirection: "row", gap: 10 },
  weight: { fontWeight: "600" },
  fill: { flex: 1 },
  stack: { gap: 4 },
  section: { gap: 9 },
  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: 6 },
  details: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 9,
    paddingVertical: 14,
    minHeight: 66,
  },
  check: { width: 44, minHeight: 54, alignItems: "center", justifyContent: "center" },
  indicator: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.75,
  },
  group: { borderRadius: radii.tile, overflow: "hidden" },
});

export function PriceSummary({
  list,
  servings,
  manual,
  preview,
}: {
  list: BasketSummary;
  servings: number | null;
  manual: boolean;
  preview: boolean;
}) {
  const t = useTokens();
  const priced = list.items.length - list.unpricedCount;
  const stores = [
    ...new Set(
      list.items.flatMap((item) => (item.price && item.productId ? [origin(item.price)] : [])),
    ),
  ];
  const anyStale = list.items.some((item) => item.price && item.productId && stale(item.price));
  const purchaseKnown = list.shoppingCount === 0 || list.missingPurchases < list.shoppingCount;
  return (
    <View style={[styles.card, { backgroundColor: t.oliveTint }]}>
      {priced > 0 || !list.shoppingCount ? (
        <View style={styles.columns}>
          <View style={[styles.fill, styles.stack]}>
            <AppText variant="caption" tone="olive">
              {list.unpricedCount ? "Coût partiel" : preview ? "Coût recette" : "Ingrédients"}
            </AppText>
            <AppText variant="section">{priced ? money(list.costCents) : "—"}</AppText>
            {servings && priced ? (
              <AppText variant="caption">
                {copy.perPerson(money(list.costCents / servings))}
              </AppText>
            ) : null}
          </View>
          <View style={[styles.fill, styles.stack]}>
            <AppText variant="caption" tone="olive">
              {list.missingPurchases ? "Caisse partielle" : copy.cash}
            </AppText>
            <AppText variant="section">{purchaseKnown ? money(list.purchaseCents) : "—"}</AppText>
            <AppText variant="caption">
              {list.items.length > list.shoppingCount ? "Hors stock maison" : "Paquets entiers"}
            </AppText>
          </View>
        </View>
      ) : (
        <AppText variant="secondary" style={styles.weight}>
          {manual ? "Touchez un ingrédient pour saisir son prix dans ce magasin." : copy.hint}
        </AppText>
      )}
      {list.unpricedCount > 0 ? (
        <AppText variant="secondary" tone="olive" style={styles.weight}>
          {copy.priced(priced, list.items.length)}
        </AppText>
      ) : null}
      {stores.length > 0 ? (
        <AppText variant="caption" tone="secondary">
          {stores.join(" · ")}
          {anyStale ? " · Prix de plus de 24 h" : ""}
        </AppText>
      ) : null}
      {list.items.some((i) => i.estimated) ? (
        <AppText variant="caption" tone="secondary">
          {copy.approximate}
        </AppText>
      ) : null}
    </View>
  );
}

const groupItems = (items: BasketItem[], preview: boolean) => {
  const groups = new Map<string, BasketItem[]>();
  for (const item of items) {
    const label = item.home
      ? "À la maison"
      : preview
        ? "Ingrédients"
        : aisle(item.ingredient?.categoryKey);
    const rows = groups.get(label) ?? [];
    rows.push(item);
    groups.set(label, rows);
  }
  return [...groups];
};

type Dispatch = (action: Parameters<typeof changeBasket>[1]) => void;
export function ShoppingItems({
  list,
  basket,
  preview,
  dispatch,
  store,
}: {
  store: ShoppingStore | null;
  list: BasketSummary;
  basket: ShoppingSnapshot;
  preview: boolean;
  dispatch: Dispatch;
}) {
  const t = useTokens();
  const [active, setActive] = useState<string | null>(null);
  const selected = active === null ? undefined : list.items.find((i) => i.lineIds.includes(active));
  const close = () => setActive(null);
  return (
    <>
      {store?.provider !== "manual" ? (
        <Suggestions
          store={store}
          list={list}
          basket={basket}
          onChoose={(prices) => dispatch({ kind: "suggestions", prices })}
        />
      ) : null}
      {groupItems(list.items, preview).map(([label, rows]) => (
        <View key={label} style={styles.section}>
          <AppText variant="secondary" style={styles.weight} tone="secondary">
            {label}
          </AppText>
          <View style={[styles.group, { backgroundColor: t.card }]}>
            {rows.map((item, index) => {
              const priced = item.costCents !== null && item.purchaseCents !== null;
              const cost = preview ? item.costCents : item.purchaseCents;
              const mark = item.done || item.home;
              const needs = quantity(item.quantity, item.unit, basket.units);
              const recipes = item.sources
                .filter((s) => !s.id.startsWith("extra:"))
                .map((s) => s.title);
              return (
                <View
                  key={JSON.stringify([item.key, item.home])}
                  style={[
                    styles.row,
                    index > 0 && {
                      borderTopColor: t.hairline,
                      borderTopWidth: StyleSheet.hairlineWidth,
                    },
                  ]}
                >
                  {!preview && !item.home ? (
                    <Tactile
                      accessibilityRole="checkbox"
                      accessibilityLabel={`${item.name} · ${needs}`}
                      accessibilityState={{ checked: item.done }}
                      onPress={() => dispatch({ kind: "check", item })}
                      style={styles.check}
                    >
                      <View
                        style={[
                          styles.indicator,
                          {
                            borderColor: item.done ? t.oliveText : t.hairline,
                            backgroundColor: item.done ? t.oliveText : "transparent",
                          },
                        ]}
                      >
                        {item.done ? <Icon name="check" color={t.card} size={16} /> : null}
                      </View>
                    </Tactile>
                  ) : null}
                  <Tactile
                    accessibilityHint="Préciser la quantité ou choisir le produit et son prix"
                    onPress={() => setActive(item.lineIds[0] ?? null)}
                    style={styles.details}
                  >
                    <View style={[styles.stack, styles.fill]}>
                      <AppText
                        style={[
                          styles.weight,
                          mark && { textDecorationLine: "line-through", color: t.textSecondary },
                        ]}
                      >
                        {item.name}
                      </AppText>
                      <AppText variant="secondary" tone={mark ? "secondary" : "olive"}>
                        {item.estimated ? "≈ " : ""}
                        {needs}
                        {item.packs && item.price && !item.home
                          ? ` · ${item.packs} × ${quantity(purchaseIncrement(item.price), item.unit)}`
                          : ""}
                      </AppText>
                      {priced && item.price ? (
                        <AppText tone="secondary" variant="caption" numberOfLines={2}>
                          {item.price.source === "s-kaupat" ? item.price.name : origin(item.price)}
                        </AppText>
                      ) : null}
                      {item.surplus && !item.home ? (
                        <AppText variant="caption" tone="olive">
                          {copy.left(quantity(item.surplus, item.unit))}
                        </AppText>
                      ) : null}
                      {!preview && recipes.length ? (
                        <AppText variant="caption" tone="secondary" numberOfLines={2}>
                          {recipes.join(" · ")}
                        </AppText>
                      ) : null}
                    </View>
                    <View style={{ gap: 3, alignItems: "flex-end" }}>
                      <AppText
                        style={styles.weight}
                        tone={mark ? "secondary" : "olive"}
                        variant="secondary"
                      >
                        {item.home
                          ? "En stock"
                          : cost !== null
                            ? money(cost)
                            : item.quantity === null
                              ? "Quantité"
                              : item.price
                                ? "Conversion"
                                : "Prix"}
                      </AppText>
                      {preview &&
                      item.purchaseCents !== null &&
                      item.costCents !== item.purchaseCents ? (
                        <AppText variant="caption" tone="secondary">
                          {copy.checkout(money(item.purchaseCents))}
                        </AppText>
                      ) : null}
                    </View>
                    <Icon name="chevronRight" color={t.textSecondary} size={16} />
                  </Tactile>
                </View>
              );
            })}
          </View>
        </View>
      ))}
      {selected ? (
        <PriceEditor
          key={selected.key}
          store={store}
          item={selected}
          basket={basket}
          onClose={close}
          onAdjust={(key, amount) => dispatch({ kind: "amount", key, amount })}
          onChoose={(price) => {
            dispatch({ kind: "price", key: priceKey(selected), price });
            close();
          }}
          onHome={
            preview
              ? undefined
              : () => {
                  dispatch({ kind: "home", item: selected });
                  close();
                }
          }
        />
      ) : null}
    </>
  );
}
