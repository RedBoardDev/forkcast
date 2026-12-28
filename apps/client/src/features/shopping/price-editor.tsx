import {
  type ShoppingSnapshot,
  type ShoppingStore,
  type StorePrice,
  searchStoreProducts,
} from "@forkcast/core/contracts";
import { useMutation } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { useMemo, useState } from "react";
import { ActivityIndicator, Keyboard, StyleSheet, View } from "react-native";
import { useApi } from "../../lib/api/session";
import { AppText, Button, Segments, TaskModal, TextField, useTokens } from "../../ui";
import { type Adjust, AmountEditor, type AmountTarget, amountUnits } from "./amount-editor";
import { adjustmentKey, type BasketItem } from "./basket";
import { shoppingCopy as copy } from "./copy";
import { money, quantity } from "./display";
import { manualPrice, quoteItem, rankOffers, resolveOffer, withSavedConversion } from "./price";
import { PriceCard } from "./price-card";
import { acceptsOffer } from "./profile";

interface Props {
  readonly store: ShoppingStore | null;
  readonly item: BasketItem;
  readonly basket: ShoppingSnapshot;
  readonly onChoose: (price: StorePrice | null) => void;
  readonly onAdjust: Adjust;
  readonly onClose: () => void;
  readonly onHome?: (() => void) | undefined;
}

const styles = StyleSheet.create({ block: { gap: 10 }, bold: { fontWeight: "600" } });

export function PriceEditor({ store, item, basket, onChoose, onClose, onHome, onAdjust }: Props) {
  const api = useApi();
  const t = useTokens();
  const previous = item.price;
  const [editing, setEditing] = useState<AmountTarget | null>(null);
  const targets = useMemo(() => {
    const ids = new Set(item.quantity === null ? item.lineIds : item.priceLines.map((l) => l.id));
    return basket.sources.flatMap((source) =>
      source.lines.filter((line) => ids.has(line.id)).map((line) => ({ source, line })),
    );
  }, [basket.sources, item]);
  const manualOnly = store?.provider === "manual";
  const [mode, setMode] = useState<"s-kaupat" | "manual">(
    manualOnly ? "manual" : (previous?.source ?? "s-kaupat"),
  );
  const [query, setQuery] = useState(item.ingredient?.finnishName ?? item.name);
  const [selection, setSelection] = useState<StorePrice | null>(
    previous?.source === "s-kaupat" ? previous : null,
  );
  const [ratio, setRatio] = useState<{ productId: string; value: string } | null>(null);
  const manual = previous?.source === "manual" ? previous : undefined;
  const [price, setPrice] = useState(
    manual ? (manual.priceCents / 100).toFixed(2).replace(".", ",") : "",
  );
  const [size, setSize] = useState(manual ? String(manual.size) : "");
  const [unit, setUnit] = useState<StorePrice["unit"]>(
    manual?.unit ??
      (item.unit === "piece"
        ? "piece"
        : basket.units.some((u) => u.id === item.unit && u.dimension === "volume") ||
            item.unit === "ml"
          ? "ml"
          : "g"),
  );
  const [loose, setLoose] = useState(manual?.loose ?? false);
  const [shop, setShop] = useState(store?.name ?? manual?.storeName ?? "");
  const search = useMutation({
    mutationFn: async ({ value, refresh }: { value: string; refresh: boolean }) => {
      const result = searchStoreProducts.response.parse(
        await api.call(searchStoreProducts, {
          body: { query: value, storeId: store?.id, refresh: refresh ? true : undefined },
        }),
      );
      const items = result.items.filter((p) => acceptsOffer(store, p));
      return { items, partial: result.partial || items.length !== result.items.length };
    },
    retry: false,
  });
  const run = (text: string, refresh = false) => {
    const value = text.trim();
    if (value.length < 2 || value.length > 400 || search.isPending) return;
    Keyboard.dismiss();
    setSelection(null);
    setRatio(null);
    search.mutate({ value, refresh });
  };
  const selected = useMemo(() => {
    if (mode !== "manual") return selection;
    const offer = manualPrice(item.name, size, price, unit, loose, shop, store?.id);
    return offer && withSavedConversion(offer, manual);
  }, [mode, selection, item.name, size, price, unit, loose, shop, store?.id, manual]);
  const { resolved, quote, missingUnit, ratioText } = useMemo(
    () =>
      resolveOffer(
        basket,
        item,
        selected,
        ratio && ratio.productId === selected?.productId ? ratio.value : null,
      ),
    [basket, item, selected, ratio],
  );
  const canSave = resolved && quote?.costCents != null;
  const offers = useMemo(
    () => rankOffers(basket, item, search.data?.items ?? []),
    [basket, item, search.data],
  );
  const savedQuote = useMemo(
    () => (previous?.source === "s-kaupat" ? quoteItem(basket, item, previous) : undefined),
    [basket, item, previous],
  );
  const canSearch = query.trim().length >= 2 && query.trim().length <= 400;
  const [linkFailed, setLinkFailed] = useState(false);
  const open = (url: string) => {
    void Linking.openURL(url).catch(() => setLinkFailed(true));
  };
  if (editing)
    return (
      <AmountEditor
        target={editing}
        basket={basket}
        onClose={() => setEditing(null)}
        onAdjust={onAdjust}
      />
    );
  return (
    <TaskModal
      visible
      title={item.name}
      onClose={onClose}
      footer={
        item.quantity === null ? undefined : (
          <View style={styles.block}>
            {quote?.costCents != null && quote.purchaseCents !== null ? (
              <AppText variant="secondary" tone="olive" style={styles.bold}>
                {copy.pricePair(money(quote.costCents), money(quote.purchaseCents))}
              </AppText>
            ) : null}
            <Button
              disabled={!canSave}
              label={previous ? "Mettre à jour le prix" : "Utiliser ce prix"}
              onPress={() => {
                if (canSave) onChoose(resolved);
              }}
            />
          </View>
        )
      }
    >
      <View style={styles.block}>
        <AppText variant="section">{quantity(item.quantity, item.unit, basket.units)}</AppText>
        <AppText variant="secondary" tone="secondary">
          {item.ingredient
            ? `Ce choix sera réutilisé pour « ${item.ingredient.label} » dans vos recettes.`
            : "Ce prix restera lié à cette ligne."}
        </AppText>
        {targets.map(({ source, line }) => {
          const key = adjustmentKey(source, line);
          const adjusted = basket.adjustments?.[key];
          const label = adjusted
            ? `Estimation · ${quantity(adjusted.quantity, adjusted.unit)}`
            : "Préciser la quantité";
          return (
            <Button
              key={key}
              label={targets.length > 1 ? `${label} · ${source.title} · ${line.name}` : label}
              variant={item.quantity === null ? "primary" : "tertiary"}
              onPress={() => setEditing({ source, line })}
            />
          );
        })}
        {onHome ? (
          <Button
            variant="secondary"
            icon={item.home ? "cart" : "check"}
            label={item.home ? "Remettre sur la liste" : "Déjà à la maison"}
            onPress={onHome}
          />
        ) : null}
      </View>
      {item.quantity === null ? (
        <AppText tone="secondary">{copy.missingQuantity}</AppText>
      ) : (
        <>
          {store ? (
            <AppText variant="secondary" tone="olive">
              {store.name}
            </AppText>
          ) : null}
          {!manualOnly ? (
            <Segments
              selected={mode}
              options={
                [
                  { value: "s-kaupat", label: "S-kaupat" },
                  { value: "manual", label: "Prix manuel" },
                ] as const
              }
              onSelect={(v) => {
                setMode(v);
                setRatio(null);
              }}
            />
          ) : null}
          {mode === "manual" ? (
            <>
              <TextField
                label="Prix en euros"
                placeholder="3,49"
                value={price}
                onChangeText={setPrice}
                keyboardType="decimal-pad"
              />
              <Segments
                selected={unit}
                options={amountUnits}
                onSelect={(v) => {
                  setUnit(v);
                  setRatio(null);
                  if (v === "piece") setLoose(false);
                }}
              />
              <TextField
                label={loose ? "Quantité de référence" : "Quantité par paquet"}
                placeholder={unit === "piece" ? "6" : unit === "ml" ? "1000" : "500"}
                value={size}
                onChangeText={setSize}
                keyboardType="decimal-pad"
              />
              {unit !== "piece" ? (
                <Segments
                  selected={loose ? "loose" : "pack"}
                  options={
                    [
                      { value: "pack", label: "Paquet entier" },
                      { value: "loose", label: "En vrac" },
                    ] as const
                  }
                  onSelect={(v) => setLoose(v === "loose")}
                />
              ) : null}
              {!store ? (
                <TextField
                  label="Magasin (facultatif)"
                  placeholder="S-market"
                  value={shop}
                  onChangeText={setShop}
                />
              ) : null}
              {price && size && !selected ? (
                <AppText tone="coral" variant="secondary">
                  {copy.invalidPrice}
                </AppText>
              ) : null}
            </>
          ) : (
            <>
              <View style={styles.block}>
                <TextField
                  label="Nom en finnois, code-barres ou lien"
                  placeholder="Par ex. maito"
                  value={query}
                  autoCorrect={false}
                  autoCapitalize="none"
                  returnKeyType="search"
                  onSubmitEditing={() => run(query)}
                  onChangeText={(v) => {
                    setQuery(v);
                    search.reset();
                    setSelection(null);
                    setRatio(null);
                  }}
                />
                <Button
                  variant="secondary"
                  label="Chercher sur S-kaupat"
                  icon="search"
                  disabled={!canSearch || search.isPending}
                  onPress={() => run(query)}
                />
              </View>
              {previous?.source === "s-kaupat" && search.isIdle ? (
                <View style={styles.block}>
                  <AppText variant="secondary" tone="secondary">
                    {copy.stored}
                  </AppText>
                  <PriceCard
                    price={previous}
                    active={selection === previous}
                    onPress={() => {
                      setSelection(previous);
                      setRatio(null);
                    }}
                    quote={savedQuote}
                  />
                  <Button
                    label="Actualiser ce produit"
                    icon="rotateCcw"
                    variant="tertiary"
                    onPress={() => run(previous.productId, true)}
                  />
                </View>
              ) : null}
              {search.isPending ? (
                <ActivityIndicator color={t.oliveText} accessibilityLabel="Recherche en cours" />
              ) : null}
              {search.isError || search.isPaused ? (
                <AppText tone="coral" variant="secondary">
                  {copy.unavailable}
                </AppText>
              ) : null}
              {search.data && !offers.length ? (
                <AppText tone="secondary">
                  {search.data.partial ? copy.unknownPack : copy.noResults}
                </AppText>
              ) : null}
              {offers.length > 0 ? (
                <View style={styles.block}>
                  <AppText tone="secondary" variant="caption">
                    {copy.checkProduct}
                  </AppText>
                  {offers.length > 1 ? (
                    <AppText tone="secondary" variant="caption">
                      {copy.sorted}
                    </AppText>
                  ) : null}
                  {offers.map(({ price: p, quote: estimate }) => (
                    <PriceCard
                      key={p.productId}
                      price={p}
                      active={selection?.productId === p.productId}
                      onPress={() => {
                        setSelection(p);
                        setRatio(null);
                      }}
                      quote={estimate}
                    />
                  ))}
                  {search.data?.partial ? (
                    <AppText tone="secondary" variant="caption">
                      {copy.partial}
                    </AppText>
                  ) : null}
                </View>
              ) : null}
              {selection?.source === "s-kaupat" && /^\d{8,14}$/.test(selection.productId) ? (
                <Button
                  label="Voir la fiche S-kaupat"
                  variant="tertiary"
                  icon="externalLink"
                  onPress={() =>
                    open(
                      `https://www.s-kaupat.fi/tuote/${selection.productId}?storeId=${encodeURIComponent(selection.storeId)}`,
                    )
                  }
                />
              ) : (
                <Button
                  label="Ouvrir S-kaupat"
                  variant="tertiary"
                  icon="externalLink"
                  onPress={() =>
                    open(
                      "https://www.s-kaupat.fi/hakutulokset?queryString=" +
                        encodeURIComponent(query.trim()) +
                        (store ? `&storeId=${encodeURIComponent(store.id)}` : ""),
                    )
                  }
                />
              )}
              {linkFailed ? (
                <AppText variant="caption" tone="coral">
                  {copy.linkFailed}
                </AppText>
              ) : null}
            </>
          )}
          {missingUnit && selected ? (
            <View style={styles.block}>
              <TextField
                label={
                  "Pour " +
                  quantity(1, missingUnit, basket.units) +
                  ", combien de " +
                  (selected.unit === "piece" ? "pièces" : selected.unit) +
                  " ?"
                }
                value={ratioText}
                keyboardType="decimal-pad"
                onChangeText={(value) => setRatio({ productId: selected.productId, value })}
              />
              <AppText variant="caption" tone="secondary">
                {copy.personal}
              </AppText>
            </View>
          ) : null}
          {selected && !canSave && (!missingUnit || !!ratioText) ? (
            <AppText tone="secondary">{copy.invalidUnit}</AppText>
          ) : null}
        </>
      )}
      {previous && item.quantity !== null ? (
        <Button
          label="Oublier ce prix"
          icon="trash"
          variant="tertiary"
          onPress={() => onChoose(null)}
        />
      ) : null}
    </TaskModal>
  );
}
