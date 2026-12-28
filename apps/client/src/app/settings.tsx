import Constants from "expo-constants";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Platform, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { clearRecentSearches, readRecentSearches } from "../features/search/recent-searches";
import { PortionPicker } from "../features/settings/portions";
import { confirmAction, Group, Row, SymbolBox, Toggle } from "../features/settings/rows";
import { ServerGroup } from "../features/settings/server";
import { StoreCard } from "../features/settings/store-card";
import { useBasket } from "../features/shopping/store";
import { defaultPreferences, updatePreferences, usePreferences } from "../lib/preferences";
import { strings } from "../lib/strings";
import { AppText, Segments, useTokens } from "../ui";
import { feedback } from "../ui/feedback";

const themes = [
  { value: "system", label: "Système" },
  { value: "light", label: "Clair" },
  { value: "dark", label: "Sombre" },
] as const;
const layout = [
  { value: "grid", label: "Grille" },
  { value: "list", label: "Liste" },
] as const;
const appearance = "Thème";
const library = "Bibliothèque";
const version = Constants.expoConfig?.version;
const footer =
  version && version !== "0.0.0" ? `Forkcast · ${version} · AGPL-3.0` : "Forkcast · AGPL-3.0";

function DisplayGroup() {
  const prefs = usePreferences();
  return (
    <Group title="Affichage et interactions">
      <View style={styles.choice}>
        <View style={styles.line}>
          <SymbolBox icon="palette" color="mustard" />
          <AppText>{appearance}</AppText>
        </View>
        <Segments
          options={themes}
          selected={prefs.theme}
          onSelect={(theme) => updatePreferences({ theme })}
        />
      </View>
      <View style={styles.choice}>
        <View style={styles.line}>
          <SymbolBox icon={prefs.compact ? "list" : "grid"} />
          <AppText>{library}</AppText>
        </View>
        <Segments
          options={layout}
          selected={prefs.compact ? "list" : "grid"}
          onSelect={(value) => updatePreferences({ compact: value === "list" })}
        />
      </View>
      {Platform.OS !== "web" ? (
        <Toggle
          title="Retours haptiques"
          icon="phone"
          color="mint"
          value={prefs.haptics}
          onChange={(haptics) => {
            updatePreferences({ haptics });
            if (haptics) feedback("light");
          }}
        />
      ) : null}
    </Group>
  );
}

function LocalData() {
  const { basket, dispatch } = useBasket();
  const remember = usePreferences((s) => s.rememberSearches);
  const [count, setCount] = useState(() => readRecentSearches().length);
  const prices = Object.keys(basket.prices).length;
  const clear = () => {
    clearRecentSearches();
    setCount(0);
    feedback("success");
  };
  const priceNote = basket.store?.name ?? "Sans magasin sélectionné";
  const toggle = (rememberSearches: boolean) => {
    if (rememberSearches || !count) updatePreferences({ rememberSearches });
    else
      confirmAction(
        "Désactiver l’historique ?",
        "Les recherches récentes seront aussi effacées de cet appareil.",
        "Désactiver",
        () => {
          clear();
          updatePreferences({ rememberSearches: false });
        },
      );
  };
  return (
    <Group
      title={strings.settings.local}
      note="Les préférences restent sur cet appareil. La liste, les magasins et les prix sont propres au serveur associé."
    >
      <Toggle
        title="Mémoriser les recherches"
        color="mint"
        icon="search"
        value={remember}
        onChange={toggle}
      />
      {count ? (
        <Row
          icon="trash"
          title={strings.settings.forget}
          value={String(count)}
          accessory={null}
          onPress={() =>
            confirmAction(
              "Effacer les recherches ?",
              "L’historique de recherche des recettes sera supprimé.",
              "Effacer",
              clear,
            )
          }
        />
      ) : null}
      {prices ? (
        <Row
          icon="cart"
          title="Effacer les prix"
          description={priceNote}
          value={String(prices)}
          accessory={null}
          onPress={() =>
            confirmAction(
              "Effacer les prix ?",
              `Les ${prices} prix enregistrés pour « ${priceNote} » et les coches d’achat seront effacés. Votre liste et les prix des autres magasins restent disponibles.`,
              "Effacer",
              () => {
                dispatch({ kind: "resetPrices" });
                feedback("success");
              },
            )
          }
        />
      ) : null}
      <Row
        icon="rotateCcw"
        title="Réinitialiser les préférences"
        accessory={null}
        onPress={() =>
          confirmAction(
            "Rétablir les réglages par défaut ?",
            "Les choix de cuisine, d’affichage et d’historique seront réinitialisés. Vos magasins, prix, recettes et votre liste seront conservés.",
            "Réinitialiser",
            () => {
              updatePreferences(defaultPreferences);
              feedback("success");
            },
          )
        }
      />
    </Group>
  );
}

export default function SettingsScreen() {
  const t = useTokens();
  const router = useRouter();
  const { basket } = useBasket();
  const prefs = usePreferences();
  const insets = useSafeAreaInsets();
  const [portions, setPortions] = useState(false);
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: t.background }}
      contentContainerStyle={[styles.content, { paddingBottom: 26 + insets.bottom }]}
    >
      <StoreCard store={basket.store} />
      <Group title="Courses">
        <Row icon="cart" title="Liste de courses" onPress={() => router.push("/courses")} />
        <Toggle
          icon="leaf"
          color="mint"
          title="Ingrédients facultatifs"
          description="Les inclure dans les coûts et les courses."
          value={prefs.includeOptional}
          onChange={(includeOptional) => updatePreferences({ includeOptional })}
        />
      </Group>
      <Group title="En cuisine">
        <Row
          title="Portions par défaut"
          icon="people"
          color="coral"
          value={
            prefs.servings === null ? "Selon la recette" : strings.library.servings(prefs.servings)
          }
          onPress={() => setPortions(true)}
        />
        <Toggle
          icon="screen"
          color="mustard"
          title="Garder l’écran allumé"
          description="Pendant la cuisson"
          value={prefs.keepAwake}
          onChange={(keepAwake) => updatePreferences({ keepAwake })}
        />
      </Group>
      <DisplayGroup />
      <LocalData />
      <ServerGroup />
      <AppText tone="secondary" variant="caption" style={styles.footer}>
        {footer}
      </AppText>
      {portions ? <PortionPicker onClose={() => setPortions(false)} /> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    width: "100%",
    maxWidth: 600,
    alignSelf: "center",
    paddingHorizontal: 17,
    paddingTop: 17,
    gap: 23,
  },
  choice: { gap: 10, padding: 14 },
  line: { flexDirection: "row", alignItems: "center", gap: 11 },
  footer: { textAlign: "center", paddingVertical: 6 },
});
