import { useState } from "react";
import { StyleSheet, View } from "react-native";
import {
  AppText,
  Button,
  GlassIconButton,
  Icon,
  Segments,
  Tactile,
  TaskModal,
  TextField,
  useTokens,
} from "../../ui";
import { quantity } from "../shopping/display";
import { type DraftFood, type Food, makeFood, validAmount } from "./fridge";

const units = [
  { value: "piece", label: "Pièces" },
  { value: "g", label: "Grammes" },
  { value: "ml", label: "Millilitres" },
] as const;
const unknown = "Laissez la quantité vide en cas de doute.";
const amountHint = "Entrez un nombre positif, jusqu’à 100 000.";
const priority = "À finir en premier";
const priorityHint = "Faire remonter les recettes qui l’utilisent.";
const nameHint = "100 caractères maximum pour le nom.";
export function FoodEditor({
  food,
  onClose,
  onSave,
  onRemove,
}: {
  food: DraftFood | undefined;
  onClose: () => void;
  onSave: (food: DraftFood) => void;
  onRemove: () => void;
}) {
  const t = useTokens();
  const [name, setName] = useState(food?.name ?? "");
  const [amount, setAmount] = useState(String(food?.quantity ?? "").replace(".", ","));
  const [unit, setUnit] = useState<NonNullable<Food["unit"]>>(food?.unit ?? "piece");
  const [first, setFirst] = useState(food?.priority ?? false);
  const [localId] = useState(() => food?.localId ?? `manual-${Date.now()}`);
  const next = makeFood(name, amount, unit, first, localId);
  return (
    <TaskModal
      visible
      title={food ? "Modifier l’aliment" : "Ajouter un aliment"}
      onClose={onClose}
      footer={
        <Button
          label={food ? "Confirmer l’aliment" : "Ajouter au frigo"}
          disabled={!next}
          onPress={() => {
            if (next) onSave(next);
          }}
        />
      }
    >
      <TextField
        label="Aliment"
        placeholder="Par ex. courgette"
        value={name}
        onChangeText={setName}
      />
      {name.trim().length > 100 ? (
        <AppText tone="coral" variant="secondary">
          {nameHint}
        </AppText>
      ) : null}
      <View style={{ gap: 10 }}>
        <TextField
          label="Quantité disponible"
          placeholder="Inconnue"
          keyboardType="decimal-pad"
          value={amount}
          onChangeText={setAmount}
        />
        <Segments selected={unit} options={units} onSelect={setUnit} />
        {!validAmount(amount) ? (
          <AppText variant="secondary" tone="coral">
            {amountHint}
          </AppText>
        ) : (
          <AppText variant="secondary" tone="secondary">
            {unknown}
          </AppText>
        )}
      </View>
      <Tactile
        style={[styles.priority, { backgroundColor: first ? t.mustardTint : t.card }]}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: first }}
        onPress={() => setFirst(!first)}
      >
        <Icon name={first ? "starFilled" : "star"} size={24} color={t.mustardText} />
        <View style={styles.fill}>
          <AppText style={styles.bold}>{priority}</AppText>
          <AppText variant="caption" tone="secondary">
            {priorityHint}
          </AppText>
        </View>
      </Tactile>
      {food ? (
        <Button label="Retirer cet aliment" icon="trash" variant="tertiary" onPress={onRemove} />
      ) : null}
    </TaskModal>
  );
}
export function FoodRow({
  food,
  onEdit,
  onToggle,
  onPriority,
}: {
  food: DraftFood;
  onEdit: () => void;
  onToggle: () => void;
  onPriority: () => void;
}) {
  const t = useTokens();
  const measured =
    food.quantity === null
      ? "Quantité inconnue"
      : (food.source === "manual" ? "" : "≈ ") + quantity(food.quantity, food.unit);
  const label = food.source === "uncertain" ? `À confirmer · ${measured}` : measured;
  return (
    <View style={[styles.row, { borderColor: t.hairline }]}>
      <Tactile
        accessibilityRole="checkbox"
        accessibilityLabel={food.name}
        accessibilityState={{ checked: food.enabled }}
        onPress={onToggle}
        style={styles.select}
      >
        <View
          style={[
            styles.check,
            {
              borderColor: food.enabled ? t.mint : t.textSecondary,
              backgroundColor: food.enabled ? t.mint : "transparent",
            },
          ]}
        >
          {food.enabled ? <Icon name="check" size={18} color={t.onMint} /> : null}
        </View>
      </Tactile>
      <Tactile
        style={[styles.fill, { paddingVertical: 12 }]}
        onPress={onEdit}
        accessibilityHint="Modifier le nom ou la quantité"
      >
        <AppText style={styles.bold} tone={food.enabled ? "primary" : "secondary"}>
          {food.name}
        </AppText>
        <AppText variant="caption" tone={food.source === "uncertain" ? "coral" : "secondary"}>
          {label}
        </AppText>
      </Tactile>
      <GlassIconButton
        plain
        label={
          food.priority ? `Retirer la priorité pour ${food.name}` : `Finir ${food.name} en premier`
        }
        icon={food.priority ? "starFilled" : "star"}
        color={food.priority ? t.mustardText : t.textSecondary}
        disabled={!food.enabled}
        onPress={onPriority}
      />
    </View>
  );
}
const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 66,
    paddingRight: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  check: {
    width: 24,
    height: 24,
    borderWidth: 1.75,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  select: { height: 50, width: 46, alignItems: "center", justifyContent: "center" },
  priority: { padding: 16, borderRadius: 20, flexDirection: "row", gap: 12, alignItems: "center" },
  fill: { flex: 1, gap: 3, minWidth: 0 },
  bold: { fontWeight: "600" },
});
