import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Platform, StyleSheet, View } from "react-native";
import { maxServingsFor, recipeOptions, unitsOptions } from "../features/recipe/display";
import { StoreCard } from "../features/settings/store-card";
import { emptyBasket, recipeSource, summarize } from "../features/shopping/basket";
import { shoppingCopy as copy } from "../features/shopping/copy";
import { ExtraItem } from "../features/shopping/extra";
import { PriceSummary, ShoppingItems } from "../features/shopping/list";
import { metadataOptions } from "../features/shopping/lookup";
import { storeKey } from "../features/shopping/profile";
import { useBasket } from "../features/shopping/store";
import { useApi } from "../lib/api/session";
import { usePreferences } from "../lib/preferences";
import {
  AppText,
  Button,
  EmptyState,
  GlassIconButton,
  Icon,
  Loading,
  radii,
  Tactile,
  useTokens,
} from "../ui";
import { feedback } from "../ui/feedback";
import { TaskScreen } from "../ui/task-screen";

const styles = StyleSheet.create({
  section: { gap: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 52 },
  fill: { flex: 1 },
  bold: { fontWeight: "600" },
  track: { height: 6, borderRadius: 3, overflow: "hidden" },
  group: { borderRadius: radii.tile, paddingHorizontal: 14, paddingVertical: 4 },
});
const portions = (n: number) => n + (n > 1 ? " portions" : " portion");

function RecipeCosts({ id, wanted, back }: { id: string; wanted: number; back: () => void }) {
  const router = useRouter();
  const api = useApi();
  const { basket, dispatch } = useBasket();
  const recipe = useQuery(recipeOptions(api, id));
  const units = useQuery(unitsOptions(api));
  const metadata = useQuery(metadataOptions(api, recipe.data));
  const portionsDefault = usePreferences((s) => s.servings);
  const [includeOptional, setIncludeOptional] = useState(
    () => usePreferences.getState().includeOptional,
  );
  const t = useTokens();
  const data = recipe.data;
  if (!data) {
    return (
      <TaskScreen title="Coût de la recette" onClose={back}>
        {recipe.isError || recipe.isPaused ? (
          <EmptyState
            icon="cloudOff"
            title="Recette indisponible"
            action={<Button label="Réessayer" onPress={() => void recipe.refetch()} />}
          />
        ) : (
          <Loading />
        )}
      </TaskScreen>
    );
  }
  const servings =
    data.servings !== null &&
    Number.isInteger(wanted) &&
    wanted >= 1 &&
    wanted <= maxServingsFor(data.servings)
      ? wanted
      : data.servings === null
        ? null
        : (portionsDefault ?? data.servings);
  const source = recipeSource(data, servings, metadata.data ?? []);
  const hasOptional = source.lines.some((l) => l.optional);
  if (!includeOptional) source.lines = source.lines.filter((l) => !l.optional);
  const preview = {
    ...emptyBasket(),
    prices: basket.prices,
    adjustments: basket.adjustments,
    sources: [source],
    units: units.data ? [...units.data.values()] : basket.units,
  };
  const list = summarize(preview);
  const included = basket.sources.some((s) => s.id === id);
  const waiting = (!metadata.data && metadata.isFetching) || (!units.data && units.isFetching);
  const add = () => {
    dispatch({ kind: "add", source, units: preview.units });
    feedback("success");
    router.replace("/courses");
  };
  return (
    <TaskScreen
      title="Coût et courses"
      onClose={back}
      footer={
        <Button
          icon="cart"
          label={included ? "Mettre à jour la liste" : "Ajouter aux courses"}
          disabled={!source.lines.length || waiting}
          onPress={add}
        />
      }
    >
      <View style={styles.section}>
        <AppText variant="recipeTitle">{data.title}</AppText>
        <AppText variant="secondary" tone="secondary">
          {servings ? portions(servings) : "Portions inconnues"}
          {included ? " · Déjà dans la liste" : ""}
        </AppText>
        {hasOptional ? (
          <Tactile
            accessibilityRole="checkbox"
            accessibilityState={{ checked: includeOptional }}
            style={styles.row}
            onPress={() => setIncludeOptional(!includeOptional)}
          >
            <Icon name={includeOptional ? "check" : "plus"} size={20} color={t.oliveText} />
            <AppText variant="secondary" tone="olive">
              {copy.optional}
            </AppText>
          </Tactile>
        ) : null}
      </View>
      <StoreCard store={basket.store} compact />
      {waiting ? (
        <Loading />
      ) : (
        <>
          {metadata.isError || units.isError || metadata.isPaused || units.isPaused ? (
            <AppText variant="secondary" tone="coral">
              {copy.catalogError}
            </AppText>
          ) : null}
          {list.items.length ? (
            <PriceSummary
              manual={basket.store?.provider === "manual"}
              list={list}
              servings={servings}
              preview
            />
          ) : (
            <AppText tone="secondary">{copy.none}</AppText>
          )}
          <ShoppingItems
            key={storeKey(basket.store)}
            store={basket.store}
            list={list}
            basket={preview}
            preview
            dispatch={dispatch}
          />
        </>
      )}
    </TaskScreen>
  );
}

function ShoppingList({ back }: { back: () => void }) {
  const t = useTokens();
  const { basket, dispatch } = useBasket();
  const api = useApi();
  const units = useQuery({ ...unitsOptions(api), enabled: !basket.units.length, retry: false });
  const [extra, setExtra] = useState(false);
  const list = summarize(basket);
  const reset = () => {
    const title = "Vider la liste ?";
    const message = "Les produits et les prix choisis seront conservés.";
    const clear = () => dispatch({ kind: "clear" });
    if (Platform.OS === "web") {
      if (globalThis.confirm?.(`${title}\n${message}`)) clear();
    } else
      Alert.alert(title, message, [
        { text: "Annuler", style: "cancel" },
        { text: "Vider", style: "destructive", onPress: clear },
      ]);
  };
  return (
    <TaskScreen
      title="Courses"
      onClose={back}
      footer={<Button label="Ajouter un article" icon="plus" onPress={() => setExtra(true)} />}
    >
      <StoreCard store={basket.store} compact />
      {!basket.sources.length ? (
        <EmptyState
          icon="cart"
          title="Votre liste est vide"
          body="Depuis une recette, choisissez les portions puis « Coût et courses ». Vous pouvez aussi ajouter un article ici."
        />
      ) : (
        <>
          <View style={styles.section}>
            <AppText variant="recipeTitle">
              {!list.shoppingCount
                ? "Tout est en stock"
                : list.doneCount === list.shoppingCount
                  ? "Courses terminées"
                  : `${list.shoppingCount - list.doneCount} à prendre`}
            </AppText>
            {list.shoppingCount > 0 ? (
              <View style={[styles.track, { backgroundColor: t.subtle }]}>
                <View
                  style={{
                    height: 6,
                    backgroundColor: t.olive,
                    width: `${(100 * list.doneCount) / list.shoppingCount}%`,
                  }}
                />
              </View>
            ) : null}
          </View>
          <PriceSummary
            manual={basket.store?.provider === "manual"}
            list={list}
            servings={null}
            preview={false}
          />
          <ShoppingItems
            key={storeKey(basket.store)}
            store={basket.store}
            list={list}
            basket={basket}
            preview={false}
            dispatch={dispatch}
          />
          <View style={styles.section}>
            <AppText variant="secondary" style={styles.bold} tone="secondary">
              {copy.sources}
            </AppText>
            <View style={[styles.group, { backgroundColor: t.card }]}>
              {basket.sources.map((s) => (
                <View key={s.id} style={styles.row}>
                  <View style={styles.fill}>
                    <AppText variant="secondary" style={styles.bold}>
                      {s.title}
                    </AppText>
                    {s.servings ? (
                      <AppText variant="caption" tone="secondary">
                        {portions(s.servings)}
                      </AppText>
                    ) : null}
                  </View>
                  <GlassIconButton
                    plain
                    icon="minus"
                    label={`Retirer ${s.title}`}
                    color={t.coralText}
                    onPress={() => dispatch({ kind: "remove", id: s.id })}
                  />
                </View>
              ))}
            </View>
            <AppText tone="secondary" variant="caption">
              {copy.local}
            </AppText>
            <Button icon="trash" label="Vider la liste" onPress={reset} variant="tertiary" />
          </View>
        </>
      )}
      {extra ? (
        <ExtraItem
          onClose={() => setExtra(false)}
          onAdd={(source) => {
            dispatch({
              kind: "add",
              source,
              units: units.data ? [...units.data.values()] : basket.units,
            });
            setExtra(false);
          }}
        />
      ) : null}
    </TaskScreen>
  );
}

export default function CoursesScreen() {
  const router = useRouter();
  const { recipeId, servings } = useLocalSearchParams<{ recipeId?: string; servings?: string }>();
  const back = () => (router.canGoBack() ? router.back() : router.replace("/"));
  return recipeId ? (
    <RecipeCosts id={recipeId} wanted={Number(servings)} back={back} />
  ) : (
    <ShoppingList back={back} />
  );
}
