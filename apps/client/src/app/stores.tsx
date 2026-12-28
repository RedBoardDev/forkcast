import {
  findStores,
  type ShoppingStore,
  STORE_CHAINS,
  type StoreChain,
} from "@forkcast/core/contracts";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Group, Row } from "../features/settings/rows";
import { priceMode } from "../features/settings/store-card";
import { OtherStore, StoreDetail } from "../features/settings/store-detail";
import { storeKey } from "../features/shopping/profile";
import { useBasket } from "../features/shopping/store";
import { useApi } from "../lib/api/session";
import { AppText, Button, EmptyState, GlassIconButton, Icon, Tactile, useTokens } from "../ui";
import { feedback } from "../ui/feedback";

const chains: Record<StoreChain, string> = {
  "s-market": "S-market",
  prisma: "Prisma",
  alepa: "Alepa",
  sale: "Sale",
  herkku: "Food Market Herkku",
  "sokos-herkku": "Sokos Herkku",
  "mestarin-herkku": "Mestarin Herkku",
};
const filters = Object.values(STORE_CHAINS);
const minQuery = "Saisissez au moins deux caractères.";
const searchLabel = "Ville, code postal ou magasin";
const searchHint =
  "Trouvez un point de vente en Finlande ou ajoutez votre magasin pour saisir ses prix.";
const privacy =
  "La recherche est envoyée à S-kaupat. La carte utilise OpenStreetMap. Aucune position GPS n’est requise.";
const refine = "Précisez le nom ou le code postal pour affiner la liste.";
const status = "Recherche des magasins…";

function StoreRow({
  store,
  active,
  onPress,
}: {
  store: ShoppingStore;
  active: boolean;
  onPress: () => void;
}) {
  const t = useTokens();
  return (
    <Tactile accessibilityState={{ selected: active }} onPress={onPress} style={styles.row}>
      <View style={[styles.symbol, { backgroundColor: active ? t.oliveTint : t.subtle }]}>
        <Icon
          name={active ? "check" : store.provider === "manual" ? "store" : "pin"}
          color={active ? t.oliveText : t.textSecondary}
          size={21}
        />
      </View>
      <View style={styles.fill}>
        <AppText style={styles.bold}>{store.name}</AppText>
        <AppText variant="secondary" tone="secondary">
          {store.address || priceMode(store)}
        </AppText>
      </View>
      <Icon name="chevronRight" color={t.textSecondary} size={18} />
    </Tactile>
  );
}

export default function StoresScreen() {
  const t = useTokens();
  const router = useRouter();
  const api = useApi();
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const { basket, dispatch } = useBasket();
  const [term, setTerm] = useState("");
  const [chain, setChain] = useState<StoreChain | undefined>();
  const [search, setSearch] = useState("");
  const [preview, setPreview] = useState<ShoppingStore | null>(null);
  const [manual, setManual] = useState(false);
  const query = term.trim();
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query), 350);
    return () => clearTimeout(timer);
  }, [query]);
  const filtering = !!chain || !!query;
  const ready = search === query && (query.length >= 2 || (!!chain && !query));
  const result = useQuery({
    queryKey: ["stores", api.baseUrl, "find", search, chain ?? null],
    enabled: ready,
    staleTime: 3600000,
    retry: false,
    queryFn: async () =>
      findStores.response.parse(await api.call(findStores, { body: { query: search, chain } })),
  });
  const choose = (store: ShoppingStore | null) => {
    dispatch({ kind: "store", store });
    setPreview(null);
    setManual(false);
    feedback("success");
    if (router.canGoBack()) router.back();
    else router.replace("/settings");
  };
  const stored = (store: ShoppingStore) =>
    basket.recentStores.find((s) => storeKey(s) === storeKey(store));
  const current = (store: ShoppingStore) => storeKey(store) === storeKey(basket.store);
  const item = (store: ShoppingStore) => (
    <StoreRow
      key={storeKey(store)}
      store={store}
      active={current(store)}
      onPress={() => {
        Keyboard.dismiss();
        setPreview(store);
      }}
    />
  );
  const recent = basket.recentStores.filter((s) => !current(s));
  const toggle = (filter: StoreChain | undefined) => {
    setChain(chain === filter ? undefined : filter);
    Keyboard.dismiss();
  };
  const items = result.data?.items ?? [];
  const total = result.data?.total ?? 0;
  const alternative = (
    <Row
      icon="plus"
      color="mint"
      title="Ajouter un autre magasin"
      description="Autre enseigne, prix manuels"
      onPress={() => {
        Keyboard.dismiss();
        setManual(true);
      }}
    />
  );
  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: t.background,
          paddingTop: headerHeight,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}
    >
      <View style={styles.page}>
        <View style={styles.head}>
          <View style={[styles.search, { backgroundColor: t.card }]}>
            <Icon name="search" color={t.textSecondary} size={22} />
            <TextInput
              accessibilityLabel={searchLabel}
              placeholder={searchLabel}
              placeholderTextColor={t.textSecondary}
              value={term}
              maxLength={80}
              onChangeText={setTerm}
              autoCorrect={false}
              autoCapitalize="words"
              style={[styles.input, { color: t.text }]}
              returnKeyType="search"
              onSubmitEditing={() => setSearch(query)}
            />
            {term ? (
              <GlassIconButton
                plain
                icon="x"
                label="Effacer la recherche"
                onPress={() => {
                  setTerm("");
                  setSearch("");
                }}
              />
            ) : null}
          </View>
          {filtering ? (
            <ScrollView
              horizontal
              style={{ flexGrow: 0 }}
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.chips}
            >
              {[undefined, ...filters].map((f) => (
                <Tactile
                  key={f ?? "all"}
                  accessibilityState={{ selected: f === chain }}
                  onPress={() => toggle(f)}
                  style={[styles.chip, { backgroundColor: f === chain ? t.olive : t.card }]}
                >
                  <AppText
                    variant="secondary"
                    style={[styles.bold, { color: f === chain ? t.onOlive : t.text }]}
                  >
                    {f ? chains[f] : "Toutes"}
                  </AppText>
                </Tactile>
              ))}
            </ScrollView>
          ) : null}
        </View>
        <ScrollView
          key={JSON.stringify([search, chain])}
          automaticallyAdjustKeyboardInsets
          contentInsetAdjustmentBehavior="never"
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 30 }]}
        >
          {!filtering ? (
            <>
              {basket.store ? (
                <Group title="Magasin actuel">{item(basket.store)}</Group>
              ) : (
                <AppText tone="secondary" variant="secondary">
                  {searchHint}
                </AppText>
              )}
              {recent.length ? <Group title="Mes magasins">{recent.map(item)}</Group> : null}
              <Group title="Choisir une enseigne">
                {filters.slice(0, 4).map((f) => (
                  <Row
                    key={f}
                    title={chains[f]}
                    icon="store"
                    color={
                      f === "prisma"
                        ? "mint"
                        : f === "alepa"
                          ? "mustard"
                          : f === "sale"
                            ? "coral"
                            : "olive"
                    }
                    onPress={() => toggle(f)}
                  />
                ))}
                {alternative}
              </Group>
              <Group title="Autres enseignes S-kaupat">
                {filters.slice(4).map((f) => (
                  <Row key={f} title={chains[f]} icon="store" onPress={() => toggle(f)} />
                ))}
              </Group>
            </>
          ) : (
            <>
              {query.length === 1 ? (
                <AppText tone="secondary" variant="secondary">
                  {minQuery}
                </AppText>
              ) : !ready || result.isFetching ? (
                <View style={styles.busy}>
                  <ActivityIndicator color={t.oliveText} />
                  <AppText tone="secondary">{status}</AppText>
                </View>
              ) : result.isError || result.isPaused ? (
                <EmptyState
                  icon="cloudOff"
                  title="Annuaire indisponible"
                  body="Vos magasins enregistrés restent disponibles en effaçant la recherche."
                  action={<Button label="Réessayer" onPress={() => void result.refetch()} />}
                />
              ) : !items.length ? (
                <EmptyState
                  icon="search"
                  title="Aucun magasin trouvé"
                  body="Essayez un autre nom, un code postal ou une autre enseigne."
                />
              ) : (
                <View style={{ gap: 10 }}>
                  {items.length < total ? (
                    <AppText variant="secondary" tone="secondary">
                      {refine}
                    </AppText>
                  ) : null}
                  <Group
                    title={
                      items.length < total
                        ? `${items.length} sur ${total} magasins`
                        : `${items.length} magasin${items.length > 1 ? "s" : ""}`
                    }
                  >
                    {items.map(item)}
                  </Group>
                </View>
              )}
              <View style={[styles.panel, { backgroundColor: t.card }]}>{alternative}</View>
            </>
          )}
          <AppText tone="secondary" variant="caption">
            {privacy}
          </AppText>
        </ScrollView>
      </View>
      {manual ? <OtherStore onClose={() => setManual(false)} onSave={choose} /> : null}
      {preview ? (
        <StoreDetail
          store={preview}
          active={current(preview)}
          saved={!!stored(preview)}
          onChoose={choose}
          onClose={() => setPreview(null)}
          onForget={() => {
            dispatch({ kind: "forgetStore", store: preview });
            setPreview(null);
          }}
        />
      ) : null}
    </View>
  );
}
const styles = StyleSheet.create({
  root: { flex: 1 },
  page: { flex: 1, alignSelf: "center", width: "100%", maxWidth: 600 },
  head: { paddingHorizontal: 17, paddingTop: 14, gap: 12, paddingBottom: 10 },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 18,
    paddingHorizontal: 13,
    minHeight: 52,
  },
  input: { flex: 1, fontSize: 17, minHeight: 48, paddingVertical: 9, minWidth: 0 },
  chips: { gap: 7 },
  chip: { minHeight: 44, justifyContent: "center", paddingHorizontal: 15, borderRadius: 22 },
  content: { paddingHorizontal: 17, paddingTop: 8, gap: 21 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingVertical: 15,
    paddingHorizontal: 14,
  },
  symbol: {
    height: 36,
    width: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  fill: { flex: 1, minWidth: 0, gap: 4 },
  bold: { fontWeight: "600" },
  panel: { borderRadius: 22, overflow: "hidden" },
  busy: { paddingVertical: 36, alignItems: "center", gap: 12 },
});
