import { lookupShoppingIngredients } from "@forkcast/core/contracts";
import { ingredientRequiresReview, parseIngredientLine } from "@forkcast/core/domain";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useApi } from "../../lib/api/session";
import { AppText, Button, TaskModal, TextField } from "../../ui";
import { extraSource } from "./basket";
import { shoppingCopy as copy } from "./copy";

export function ExtraItem({
  onAdd,
  onClose,
}: {
  onAdd: (source: ReturnType<typeof extraSource>) => void;
  onClose: () => void;
}) {
  const api = useApi();
  const [value, setValue] = useState("");
  const add = useMutation({
    networkMode: "always",
    mutationFn: async (text: string) => {
      const id = `extra:${Date.now()}`;
      const source = extraSource(text, id, null);
      const name = source.lines[0]?.name ?? text;
      if (ingredientRequiresReview(parseIngredientLine(text, { language: "fr" }).note))
        return source;
      try {
        const response = await api.call(lookupShoppingIngredients, {
          body: { lines: [{ ingredientId: null, name }], language: "fr" },
        });
        return extraSource(text, id, response.items[0] ?? null);
      } catch {
        return source;
      }
    },
  });
  const disabled = add.isPending || !value.trim() || value.trim().length > 500;
  const save = () => {
    if (!disabled) add.mutate(value.trim(), { onSuccess: onAdd });
  };
  return (
    <TaskModal
      visible
      title="Ajouter un article"
      onClose={onClose}
      footer={
        <Button
          label={add.isPending ? "Ajout…" : "Ajouter à la liste"}
          disabled={disabled}
          onPress={save}
        />
      }
    >
      <TextField
        label="Quantité et article"
        placeholder="500 g de tomates"
        value={value}
        onChangeText={setValue}
        returnKeyType="done"
        onSubmitEditing={save}
      />
      <AppText variant="secondary" tone="secondary">
        {copy.extraHint}
      </AppText>
    </TaskModal>
  );
}
