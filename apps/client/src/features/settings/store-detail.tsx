import { locateStore, type ShoppingStore } from "@forkcast/core/contracts";
import { useQuery } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { useState } from "react";
import { ActivityIndicator, Keyboard, Platform, View } from "react-native";
import { useApi } from "../../lib/api/session";
import { AppText, Button, TaskModal, TextField, useTokens } from "../../ui";
import { customStore } from "../shopping/profile";
import { confirmAction } from "./rows";
import { priceMode } from "./store-card";
import { StoreMap } from "./store-map";

const manualHint =
  "Saisissez les prix en euros de cette enseigne depuis une recette ou la liste de courses.";
const onlineHint =
  "Vous validez les prix publics de ce magasin avant de les utiliser. Le stock en rayon peut varier.";
const switchHint =
  "La liste et les articles à la maison sont conservés. Les achats sont décochés et les prix changent avec le magasin.";
const noMap = "Carte indisponible. Vous pouvez choisir le magasin avec son adresse.";
const failed = "Impossible d’ouvrir l’application de cartographie.";
const formHint =
  "L’adresse permet de distinguer deux magasins du même nom. Ces informations restent sur votre appareil.";
const noLocation = "Aucune position GPS n’est demandée.";

export function OtherStore({
  onClose,
  onSave,
}: {
  onClose: () => void;
  onSave: (store: ShoppingStore) => void;
}) {
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const valid = name.trim().length > 0 && name.trim().length <= 100 && address.trim().length <= 180;
  const save = () => {
    Keyboard.dismiss();
    if (valid) onSave(customStore(name, address));
  };
  return (
    <TaskModal
      visible
      title="Autre magasin"
      onClose={onClose}
      footer={<Button label="Choisir ce magasin" disabled={!valid} onPress={save} />}
    >
      <AppText>{manualHint}</AppText>
      <TextField
        label="Nom du magasin"
        placeholder="Par ex. K-Market, Lidl…"
        value={name}
        onChangeText={setName}
        autoCorrect={false}
      />
      <TextField
        label="Adresse ou quartier (facultatif)"
        placeholder="Rue, ville"
        value={address}
        onChangeText={setAddress}
        returnKeyType="done"
        onSubmitEditing={save}
      />
      {!valid && name.trim() ? (
        <AppText tone="coral" variant="secondary">
          {name.trim().length > 100
            ? "100 caractères maximum pour le nom."
            : "180 caractères maximum pour l’adresse."}
        </AppText>
      ) : null}
      <AppText tone="secondary" variant="secondary">
        {formHint}
      </AppText>
      <AppText tone="secondary" variant="secondary">
        {switchHint}
      </AppText>
    </TaskModal>
  );
}
interface PreviewProps {
  store: ShoppingStore;
  active: boolean;
  saved: boolean;
  onClose: () => void;
  onChoose: (store: ShoppingStore | null) => void;
  onForget: () => void;
}
export function StoreDetail({ store, active, saved, onClose, onChoose, onForget }: PreviewProps) {
  const t = useTokens();
  const api = useApi();
  const [mapFailed, setMapFailed] = useState(false);
  const linked = store.provider === "s-kaupat";
  const details = useQuery({
    queryKey: ["stores", api.baseUrl, "location", store.provider, store.id],
    enabled: linked && !store.coordinates,
    staleTime: 86400000,
    retry: false,
    queryFn: async () => {
      if (!linked) throw new Error("Missing store provider");
      const { item } = locateStore.response.parse(
        await api.call(locateStore, { body: { storeId: store.id, slug: store.slug } }),
      );
      if (item.id !== store.id) throw new Error("Store mismatch");
      return item;
    },
  });
  const current = linked ? (details.data ?? store) : store;
  const point = current.provider === "s-kaupat" ? current.coordinates : null;
  const open = () => {
    const address = [current.name, current.address].filter(Boolean).join(", ");
    const location = point ? `${point.latitude},${point.longitude}` : null;
    const url =
      Platform.OS === "ios"
        ? `https://maps.apple.com/?q=${encodeURIComponent(address)}${location ? `&ll=${location}` : ""}`
        : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location ?? address)}`;
    void Linking.openURL(url).catch(() => setMapFailed(true));
  };
  return (
    <TaskModal
      visible
      title={active ? "Magasin actuel" : "Fiche du magasin"}
      onClose={onClose}
      footer={
        <Button
          label={active ? "Terminé" : "Choisir ce magasin"}
          icon="check"
          onPress={() => (active ? onClose() : onChoose(current))}
        />
      }
    >
      <View style={{ gap: 6 }}>
        <AppText variant="secondary" tone="olive" style={{ fontWeight: "600" }}>
          {priceMode(current)}
        </AppText>
        <AppText variant="recipeTitle">{current.name}</AppText>
        {current.address ? (
          <AppText selectable tone="secondary">
            {current.address}
          </AppText>
        ) : null}
      </View>
      {linked ? (
        point ? (
          <StoreMap point={point} />
        ) : details.isFetching ? (
          <View
            style={{
              height: 242,
              backgroundColor: t.subtle,
              borderRadius: 22,
              justifyContent: "center",
            }}
          >
            <ActivityIndicator color={t.oliveText} accessibilityLabel="Localisation du magasin" />
          </View>
        ) : (
          <View style={{ gap: 6 }}>
            <AppText tone="secondary" variant="secondary">
              {noMap}
            </AppText>
            <Button
              label="Réessayer"
              icon="rotateCcw"
              variant="tertiary"
              onPress={() => void details.refetch()}
            />
          </View>
        )
      ) : null}
      {current.address || point ? (
        <Button
          label={Platform.OS === "ios" ? "Ouvrir dans Plans" : "Ouvrir dans Google Maps"}
          icon="externalLink"
          onPress={open}
          variant="secondary"
        />
      ) : null}
      {mapFailed ? <AppText tone="coral">{failed}</AppText> : null}
      <AppText variant="secondary">
        {linked ? onlineHint : "Ce magasin utilise uniquement vos prix manuels."}
      </AppText>
      {!active ? (
        <AppText variant="secondary" tone="secondary">
          {switchHint}
        </AppText>
      ) : null}
      {linked ? (
        <AppText variant="caption" tone="secondary">
          {noLocation}
        </AppText>
      ) : null}
      {active ? (
        <Button
          variant="tertiary"
          label="Revenir aux prix de référence"
          onPress={() => onChoose(null)}
        />
      ) : null}
      {saved && !active ? (
        <Button
          variant="tertiary"
          label="Oublier ce magasin"
          icon="trash"
          onPress={() =>
            confirmAction(
              "Oublier ce magasin ?",
              `« ${store.name} » et ses prix seront supprimés de cet appareil.`,
              "Oublier",
              onForget,
            )
          }
        />
      ) : null}
    </TaskModal>
  );
}
