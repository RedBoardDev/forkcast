import type { ShoppingSnapshot, ShoppingSource } from "@forkcast/core/contracts";
import { useState } from "react";
import { AppText, Button, Segments, TaskModal, TextField } from "../../ui";
import { type Adjustment, adjustmentKey } from "./basket";
import { shoppingCopy as copy } from "./copy";
import { quantity } from "./display";
import { decimal } from "./price";

export type AmountTarget = { source: ShoppingSource; line: ShoppingSource["lines"][number] };
export type Adjust = (key: string, amount: Adjustment | null) => void;

interface Props {
  target: AmountTarget;
  basket: ShoppingSnapshot;
  onAdjust: Adjust;
  onClose: () => void;
}

export const amountUnits = [
  { value: "g", label: "Grammes" },
  { value: "ml", label: "Millilitres" },
  { value: "piece", label: "Pièces" },
] as const;

export function AmountEditor({ target: { source, line }, basket, onAdjust, onClose }: Props) {
  const key = adjustmentKey(source, line);
  const current = basket.adjustments?.[key];
  const unitRow = basket.units.find((u) => u.id === line.unitId);
  const initialUnit =
    unitRow?.dimension === "volume" || line.unitId === "ml"
      ? "ml"
      : line.unitId === "piece"
        ? "piece"
        : "g";
  const [unit, setUnit] = useState<Adjustment["unit"]>(current?.unit ?? initialUnit);
  const [text, setText] = useState(current ? String(current.quantity).replace(".", ",") : "");
  const amount = decimal(text);
  const save = (value: Adjustment | null) => {
    onAdjust(key, value);
    onClose();
  };
  return (
    <TaskModal
      visible
      title={line.name}
      subtitle={source.title}
      onClose={onClose}
      footer={
        <Button
          label="Appliquer au calcul"
          disabled={!amount}
          onPress={() => {
            if (amount) save({ unit, quantity: amount });
          }}
        />
      }
    >
      <AppText tone="secondary">
        {source.servings
          ? `Pour ${source.servings} portion${source.servings > 1 ? "s" : ""} · `
          : ""}
        {quantity(line.quantityMax ?? line.quantityMin, line.unitId ?? line.unitRaw, basket.units)}
      </AppText>
      <Segments selected={unit} options={amountUnits} onSelect={setUnit} />
      <TextField
        label="Quantité totale utilisée"
        value={text}
        onChangeText={setText}
        keyboardType="decimal-pad"
        placeholder={unit === "piece" ? "2" : unit === "ml" ? "150" : "300"}
      />
      <AppText variant="secondary" tone="secondary">
        {copy.localEstimate}
      </AppText>
      {current ? (
        <Button variant="tertiary" label="Retirer l’estimation" onPress={() => save(null)} />
      ) : null}
    </TaskModal>
  );
}
