import { MAX_PANTRY_ITEMS, type Pantry } from "@forkcast/core/contracts";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import * as Linking from "expo-linking";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Keyboard, Platform, StyleSheet, View } from "react-native";
import { useApi } from "../../lib/api/session";
import { usePreferences } from "../../lib/preferences";
import { AppText, Button, GlassIconButton, TaskModal, useTokens } from "../../ui";
import { feedback } from "../../ui/feedback";
import { normalizePickedImage, type PickedMediaPage } from "../capture/media-capture";
import { FoodEditor, FoodRow } from "./food-editor";
import { type DraftFood, reviewScan, toPantry } from "./fridge";
import { FridgeArt } from "./fridge-banner";
import { photoError, scanPhoto } from "./scan-photo";

const copy = {
  title: "Qu’est-ce qu’on cuisine ?",
  intro:
    "Photographiez les étagères de votre frigo. Vérifiez les aliments et les quantités avant de chercher dans vos recettes.",
  privacy:
    "L’analyse envoie la photo au modèle de vision de votre serveur. Forkcast ne l’enregistre ni dans vos recettes ni dans vos brouillons.",
  denied: "Autorisez l’accès à l’appareil photo ou choisissez une image.",
  failed: "Impossible d’ouvrir cette photo. Essayez une autre image.",
  empty: "Aucun aliment identifié. Essayez une photo plus nette ou ajoutez les aliments à la main.",
  pending: "Identification des aliments et estimation des quantités…",
  estimates:
    "Les quantités sont estimées. Touchez une ligne pour la corriger et cochez les aliments à garder.",
  hint: "Marquez d’une étoile les aliments à finir en priorité.",
  replace: "Une nouvelle analyse remplacera les aliments de cette liste.",
  portions: "Portions",
  original: "Selon la recette",
  limit: `Jusqu’à ${MAX_PANTRY_ITEMS} aliments par recherche.`,
};
export function FridgeEditor({
  canScan,
  initial,
  servings,
  onApply,
  onClose,
}: {
  canScan: boolean;
  initial: readonly DraftFood[];
  servings: number | null;
  onApply: (rows: DraftFood[], pantry: Pantry) => void;
  onClose: () => void;
}) {
  const t = useTokens();
  const api = useApi();
  const prefs = usePreferences();
  const [rows, setRows] = useState([...initial]);
  const [wanted, setWanted] = useState(servings);
  const [edit, setEdit] = useState<number | null>(null);
  const [photo, setPhoto] = useState<PickedMediaPage | null>(null);
  const [reviewPhoto, setReviewPhoto] = useState<PickedMediaPage | null>(null);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      active.current?.abort();
      active.current = null;
    },
    [],
  );
  const pick = async (camera: boolean) => {
    if (busy) return;
    setDenied(false);
    setError(null);
    try {
      if (camera && Platform.OS !== "web") {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          setDenied(true);
          return;
        }
      }
      const result = camera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.9 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.9 });
      if (!result.canceled && result.assets[0])
        setPhoto(normalizePickedImage(result.assets[0], 0, "fridge"));
    } catch {
      setError(copy.failed);
    }
  };
  const cancelPhoto = () => {
    active.current?.abort();
    active.current = null;
    setBusy(false);
    setPhoto(null);
    setError(null);
  };
  const analyze = async () => {
    if (!photo || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError(null);
    const timeout = setTimeout(() => controller.abort(), 75000);
    try {
      const scan = await scanPhoto(api, photo, controller.signal);
      if (active.current !== controller) return;
      if (!scan.items.length) {
        setError(copy.empty);
        return;
      }
      setRows(reviewScan(scan));
      setReviewPhoto(photo);
      setPhoto(null);
      feedback("success");
    } catch (e) {
      if (active.current === controller) setError(photoError(e));
    } finally {
      clearTimeout(timeout);
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
      }
    }
  };
  const update = (index: number, patch: Partial<DraftFood>) =>
    setRows((all) => all.map((food, i) => (i === index ? { ...food, ...patch } : food)));
  const selected = toPantry(rows, wanted, prefs.includeOptional);
  const closeEdit = () => {
    Keyboard.dismiss();
    setEdit(null);
  };
  const manual = () => {
    cancelPhoto();
    setDenied(false);
    setEdit(rows.length);
  };
  const alert = error ? (
    <AppText tone="coral" variant="secondary">
      {error}
    </AppText>
  ) : null;
  if (edit !== null)
    return (
      <FoodEditor
        food={rows[edit]}
        onSave={(food) => {
          setRows((all) =>
            edit === all.length ? [...all, food] : all.map((f, i) => (i === edit ? food : f)),
          );
          closeEdit();
        }}
        onClose={closeEdit}
        onRemove={() => {
          setRows((all) => all.filter((_, i) => i !== edit));
          closeEdit();
        }}
      />
    );
  if (photo)
    return (
      <TaskModal
        visible
        title="Photo du frigo"
        onClose={cancelPhoto}
        footer={
          busy ? (
            <Button variant="secondary" label="Annuler l’analyse" onPress={cancelPhoto} />
          ) : (
            <Button
              icon="sparkles"
              label={error ? "Réessayer l’analyse" : "Analyser la photo"}
              onPress={() => void analyze()}
            />
          )
        }
      >
        <Image
          source={{ uri: photo.uri }}
          contentFit="contain"
          cachePolicy="none"
          style={[styles.preview, { backgroundColor: t.subtle }]}
          accessibilityLabel="Photo à analyser"
        />
        {busy ? (
          <View style={styles.working}>
            <ActivityIndicator color={t.mintText} />
            <AppText tone="mint" variant="secondary" style={styles.fill}>
              {copy.pending}
            </AppText>
          </View>
        ) : null}
        {alert}
        {rows.length > 0 ? (
          <AppText variant="secondary" tone="secondary">
            {copy.replace}
          </AppText>
        ) : null}
        <AppText tone="secondary" variant="secondary">
          {copy.privacy}
        </AppText>
        {!busy ? (
          <Button
            label="Choisir une autre photo"
            icon="image"
            variant="secondary"
            onPress={() => void pick(false)}
          />
        ) : null}
        {!busy && error && rows.length < MAX_PANTRY_ITEMS ? (
          <Button label="Saisir un aliment" icon="plus" variant="tertiary" onPress={manual} />
        ) : null}
      </TaskModal>
    );
  const actions = canScan && (
    <View style={styles.actions}>
      <Button
        label="Prendre une photo"
        icon="camera"
        onPress={() => void pick(true)}
        variant={rows.length ? "secondary" : "primary"}
      />
      <Button
        label="Choisir une photo"
        icon="image"
        variant="secondary"
        onPress={() => void pick(false)}
      />
      {denied ? (
        <>
          <AppText tone="coral" variant="secondary">
            {copy.denied}
          </AppText>
          {Platform.OS !== "web" ? (
            <Button
              label="Ouvrir les réglages"
              variant="tertiary"
              onPress={() => void Linking.openSettings().catch(() => setError(copy.denied))}
            />
          ) : null}
        </>
      ) : null}
      {alert}
    </View>
  );
  const add = (
    <Button
      label="Ajouter un aliment"
      icon="plus"
      variant={rows.length ? "secondary" : canScan ? "tertiary" : "primary"}
      onPress={manual}
    />
  );
  return (
    <TaskModal
      visible
      title="Mon frigo"
      onClose={onClose}
      footer={
        rows.length ? (
          <Button
            label={
              selected.items.length
                ? `Trouver des recettes · ${selected.items.length} aliment${selected.items.length > 1 ? "s" : ""}`
                : "Sélectionnez un aliment"
            }
            icon="search"
            disabled={!selected.items.length}
            onPress={() => onApply(rows, selected)}
          />
        ) : null
      }
    >
      {!rows.length ? (
        <>
          <View style={[styles.hero, { backgroundColor: t.mintTint }]}>
            <FridgeArt width={138} />
            <AppText variant="section" style={styles.center}>
              {copy.title}
            </AppText>
            <AppText tone="secondary" variant="secondary" style={styles.center}>
              {canScan
                ? copy.intro
                : "Ajoutez les aliments à utiliser et leurs quantités pour trouver des recettes dans votre bibliothèque."}
            </AppText>
          </View>
          {actions}
          {add}
          {canScan ? (
            <AppText tone="secondary" variant="caption">
              {copy.privacy}
            </AppText>
          ) : null}
        </>
      ) : (
        <>
          {reviewPhoto ? (
            <View style={styles.working}>
              <Image
                source={{ uri: reviewPhoto.uri }}
                cachePolicy="none"
                contentFit="cover"
                style={styles.thumbnail}
                accessibilityLabel="Votre frigo"
              />
              <AppText variant="secondary" style={styles.fill}>
                {copy.estimates}
              </AppText>
            </View>
          ) : null}
          <AppText tone="secondary" variant="secondary">
            {copy.hint}
          </AppText>
          <View style={[styles.list, { backgroundColor: t.card }]}>
            {rows.map((food, i) => (
              <FoodRow
                key={food.localId}
                food={food}
                onEdit={() => setEdit(i)}
                onToggle={() => update(i, { enabled: !food.enabled })}
                onPriority={() => update(i, { priority: !food.priority })}
              />
            ))}
          </View>
          {rows.length < MAX_PANTRY_ITEMS ? (
            add
          ) : (
            <AppText variant="caption" tone="secondary">
              {copy.limit}
            </AppText>
          )}
          <View style={[styles.portions, { backgroundColor: t.card }]}>
            <AppText style={styles.fill}>{copy.portions}</AppText>
            <GlassIconButton
              plain
              icon="minus"
              label="Moins de portions"
              disabled={wanted === null}
              onPress={() => setWanted(wanted && wanted > 1 ? wanted - 1 : null)}
            />
            <AppText tone="secondary" variant="secondary">
              {wanted ?? copy.original}
            </AppText>
            <GlassIconButton
              plain
              icon="plus"
              label="Plus de portions"
              disabled={wanted === 24}
              onPress={() => setWanted((wanted ?? 0) + 1)}
            />
          </View>
          {actions}
        </>
      )}
    </TaskModal>
  );
}

const styles = StyleSheet.create({
  hero: {
    borderRadius: 24,
    alignItems: "center",
    paddingHorizontal: 18,
    paddingVertical: 24,
    gap: 12,
  },
  center: { textAlign: "center" },
  preview: { width: "100%", height: 280, borderRadius: 22 },
  working: { flexDirection: "row", alignItems: "center", gap: 14 },
  thumbnail: { height: 84, width: 84, borderRadius: 18 },
  fill: { flex: 1, minWidth: 0 },
  portions: { padding: 14, flexDirection: "row", alignItems: "center", borderRadius: 18 },
  list: { borderRadius: 20, overflow: "hidden" },
  actions: { gap: 10 },
});
