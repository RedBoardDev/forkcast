import type { ShoppingSnapshot, SKaupatStore, StorePrice } from "@forkcast/core/contracts";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { useApi } from "../../lib/api/session";
import { AppText, Button, EmptyState, TaskModal, useTokens } from "../../ui";
import type { BasketSummary } from "./basket";
import { money } from "./display";
import { createSuggestionReview } from "./price";
import { PriceCard } from "./price-card";
import { loadSuggestions, suggestionRequest } from "./suggestion-request";

interface Props {
  readonly store: SKaupatStore | null;
  readonly basket: ShoppingSnapshot;
  readonly list: BasketSummary;
  readonly onChoose: (prices: Record<string, StorePrice>) => void;
}

const text = {
  loading: "Lecture des fiches S-kaupat…",
  confirm: "Trouvé par nom · à confirmer",
  convert: "Après validation, touchez l’ingrédient pour préciser l’équivalence.",
  body: "Vérifiez les formats. Les produits trouvés par nom restent décochés jusqu’à votre accord.",
  unavailable: "Impossible de charger les prix. Vous pouvez toujours les saisir dans la liste.",
  partial: "Certaines fiches n’ont pas pu être vérifiées.",
  none: "Touchez un ingrédient pour chercher un produit ou entrer une conversion.",
};

export function Suggestions({ store, basket, list, onChoose }: Props) {
  const api = useApi();
  const t = useTokens();
  const [open, setOpen] = useState(false);
  const [toggled, setToggled] = useState<string[]>([]);
  const request = useMemo(() => suggestionRequest(list), [list]);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const search = useMutation({
    mutationFn: (signal: AbortSignal) => loadSuggestions(api, store, request, signal),
    retry: false,
  });
  const review = useMemo(
    () => (search.data ? createSuggestionReview(basket, request.ids, search.data.items) : null),
    [basket, request, search.data],
  );
  if (!request.ids.length && !open) return null;
  const close = () => {
    active.current?.abort();
    setOpen(false);
    search.reset();
  };
  const load = () => {
    active.current?.abort();
    active.current = new AbortController();
    setToggled([]);
    setOpen(true);
    search.mutate(active.current.signal);
  };
  if (!open)
    return <Button label="Estimer avec S-kaupat" variant="secondary" icon="cart" onPress={load} />;
  const { choices, selection, chosen, quote } = review?.(toggled) ?? {
    choices: [],
    selection: [],
    chosen: {},
    quote: list,
  };
  const partialHint = `${text.partial} ${text.none}`;
  const summary = !selection.length
    ? "Aucun prix sélectionné"
    : quote.unpricedCount === quote.items.length
      ? "Conversion à préciser après validation"
      : `${quote.unpricedCount ? "Sous-total" : "Total"} · ${money(quote.costCents)} utilisés · ${quote.missingPurchases === quote.shoppingCount ? "caisse à préciser" : `${money(quote.purchaseCents)} en caisse`}`;
  return (
    <TaskModal
      visible
      title="Prix proposés"
      onClose={close}
      footer={
        choices.length ? (
          <View style={{ gap: 8 }}>
            <AppText tone="olive" variant="secondary">
              {summary}
            </AppText>
            <Button
              label={`Valider ${selection.length} prix`}
              disabled={!selection.length}
              onPress={() => {
                onChoose(chosen);
                close();
              }}
            />
          </View>
        ) : null
      }
    >
      {search.isError || search.isPaused ? (
        <EmptyState
          icon="cloudOff"
          title="S-kaupat indisponible"
          body={text.unavailable}
          action={<Button label="Réessayer" onPress={load} />}
        />
      ) : search.isPending ? (
        <View style={{ padding: 24, gap: 12, alignItems: "center" }}>
          <ActivityIndicator color={t.oliveText} />
          <AppText tone="secondary">{text.loading}</AppText>
        </View>
      ) : !choices.length ? (
        <EmptyState
          icon="search"
          title="Aucune proposition compatible"
          body={search.data?.partial ? `${text.partial} ${text.none}` : text.none}
          action={<Button label="Retour aux ingrédients" onPress={close} />}
        />
      ) : (
        <>
          <AppText variant="secondary" tone="secondary">
            {text.body}
          </AppText>
          {choices.map(({ id, item, price, selected, needsConfirmation, requiresConversion }) => (
            <View key={id} style={{ gap: 7 }}>
              <AppText style={{ fontWeight: "600" }}>{item.name}</AppText>
              {needsConfirmation ? (
                <AppText tone="olive" variant="caption">
                  {text.confirm}
                </AppText>
              ) : null}
              {requiresConversion ? (
                <AppText tone="secondary" variant="caption">
                  {text.convert}
                </AppText>
              ) : null}
              <PriceCard
                price={price}
                active={selected}
                quote={item}
                onPress={() =>
                  setToggled((prev) =>
                    prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
                  )
                }
              />
            </View>
          ))}
          {search.data?.partial ? (
            <AppText variant="caption" tone="secondary">
              {partialHint}
            </AppText>
          ) : null}
        </>
      )}
    </TaskModal>
  );
}
