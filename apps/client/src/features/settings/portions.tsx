import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { updatePreferences, usePreferences } from "../../lib/preferences";
import {
  AppText,
  Button,
  GlassIconButton,
  Segments,
  Tactile,
  TaskModal,
  useTokens,
} from "../../ui";

const choice = [
  { value: "original", label: "Selon la recette" },
  { value: "custom", label: "Personnaliser" },
] as const;
const explain =
  "Les quantités et le coût s’adaptent à l’ouverture d’une recette. Vous pourrez toujours changer les portions sur sa fiche.";
const unchanged =
  "Les recettes sans nombre de portions et les cuissons en cours restent inchangées.";

export function PortionPicker({ onClose }: { onClose: () => void }) {
  const t = useTokens();
  const current = usePreferences((s) => s.servings);
  const [original, setOriginal] = useState(current === null);
  const [size, setSize] = useState(current ?? 2);
  const save = () => {
    updatePreferences({ servings: original ? null : size });
    onClose();
  };
  return (
    <TaskModal
      visible
      title="Portions par défaut"
      onClose={onClose}
      footer={<Button label="Enregistrer" onPress={save} />}
    >
      <AppText>{explain}</AppText>
      <Segments
        options={choice}
        selected={original ? "original" : "custom"}
        onSelect={(v) => setOriginal(v === "original")}
      />
      {!original ? (
        <View style={[styles.block, { backgroundColor: t.card }]}>
          <View style={styles.row}>
            <GlassIconButton
              icon="minus"
              activeBg={t.oliveTint}
              color={t.oliveText}
              label="Une personne de moins"
              disabled={size <= 1}
              onPress={() => setSize(size - 1)}
            />
            <AppText variant="recipeTitle" style={{ textAlign: "center", flex: 1 }}>
              {size}
            </AppText>
            <GlassIconButton
              icon="plus"
              activeBg={t.oliveTint}
              color={t.oliveText}
              label="Une personne de plus"
              disabled={size >= 24}
              onPress={() => setSize(size + 1)}
            />
          </View>
          <View style={styles.row}>
            {[1, 2, 4, 6].map((n) => (
              <Tactile
                key={n}
                onPress={() => setSize(n)}
                accessibilityState={{ selected: n === size }}
                accessibilityLabel={`${n} pers.`}
                style={[styles.quick, { backgroundColor: size === n ? t.oliveTint : t.subtle }]}
              >
                <AppText tone={size === n ? "olive" : "primary"}>{n}</AppText>
              </Tactile>
            ))}
          </View>
        </View>
      ) : null}
      <AppText variant="secondary" tone="secondary">
        {unchanged}
      </AppText>
    </TaskModal>
  );
}
const styles = StyleSheet.create({
  block: { gap: 18, borderRadius: 22, padding: 18 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  quick: {
    minHeight: 46,
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 15,
  },
});
