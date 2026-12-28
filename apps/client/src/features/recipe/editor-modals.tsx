import {
  catalogLangSchema,
  type IngredientMatchCandidate,
  matchIngredients,
  rememberIngredient,
  UNIT_DIMENSIONS,
  type Unit,
  type UnitDimension,
} from "@forkcast/core/contracts";
import {
  canRememberIngredientName,
  ingredientRequiresReview,
  normalizeIngredientAlias,
  parseIngredientLine,
} from "@forkcast/core/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from "react-native";
import { isApiError } from "../../lib/api/client";
import { useApi } from "../../lib/api/session";
import { strings } from "../../lib/strings";
import { AppText, Button, FilterChip, Icon, radii, TaskModal, useTokens } from "../../ui";
import { unitDisplayLabel } from "./display";
import { type ParsedInsertLine, parsedMatchToInsertLine } from "./editor-state";
import { preparePasteBatch } from "./paste-utils";

const PACK_UNIT_IDS: ReadonlySet<string> = new Set([
  "mg",
  "g",
  "kg",
  "ml",
  "cl",
  "dl",
  "l",
  "oz",
  "lb",
  "fl_oz",
  "pint",
  "quart",
]);

const DIMENSION_ORDER: readonly UnitDimension[] = [
  UNIT_DIMENSIONS.MASS,
  UNIT_DIMENSIONS.VOLUME,
  UNIT_DIMENSIONS.COUNT,
  UNIT_DIMENSIONS.OTHER,
];

const normalizeFilter = (value: string): string =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim();

export interface PasteInsertMeta {
  readonly fallbackUsed: boolean;
  readonly insertedCount: number;
}

export const PasteIngredientsModal = ({
  visible,
  language,
  groups,
  initialGroupId,
  units,
  onInsert,
  onClose,
}: {
  readonly visible: boolean;
  readonly language: string;
  readonly groups: readonly { readonly localId: string; readonly title: string }[];
  readonly initialGroupId: string;
  readonly units: ReadonlyMap<string, Unit>;
  readonly onInsert: (
    groupId: string,
    lines: readonly ParsedInsertLine[],
    meta: PasteInsertMeta,
  ) => void;
  readonly onClose: () => void;
}) => {
  const api = useApi();
  const tokens = useTokens();
  const [text, setText] = useState("");
  const [targetGroupId, setTargetGroupId] = useState(initialGroupId);
  const [analyzing, setAnalyzing] = useState(false);

  useEffect(() => {
    if (visible) {
      setTargetGroupId(initialGroupId);
    }
  }, [visible, initialGroupId]);

  const batch = useMemo(() => preparePasteBatch(text), [text]);

  const handleAnalyze = async () => {
    if (batch.batchLines.length === 0 || analyzing) return;
    const lockedGroupId = targetGroupId;
    setAnalyzing(true);
    try {
      const response = await api.call(matchIngredients, {
        body: { lines: [...batch.batchLines], language },
      });
      const parsed = response.items.map((item) => parsedMatchToInsertLine(item));
      onInsert(lockedGroupId, parsed, { fallbackUsed: false, insertedCount: parsed.length });
      if (batch.remainingCount > 0) {
        setText(batch.remainingText);
      } else {
        setText("");
        onClose();
      }
    } catch {
      const unitList = [...units.values()];
      const fallback = batch.batchLines.map((raw) =>
        parsedMatchToInsertLine(
          parseIngredientLine(raw, {
            language,
            units: unitList.length > 0 ? unitList : undefined,
          }),
        ),
      );
      onInsert(lockedGroupId, fallback, { fallbackUsed: true, insertedCount: fallback.length });
      if (batch.remainingCount > 0) {
        setText(batch.remainingText);
      } else {
        setText("");
        onClose();
      }
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <TaskModal
      visible={visible}
      title={strings.editor.pasteSheet.title}
      subtitle={strings.editor.pasteSheet.subtitle}
      onClose={analyzing ? () => undefined : onClose}
      footer={
        <Button
          label={analyzing ? strings.editor.pasteSheet.analyzing : strings.editor.pasteSheet.submit}
          disabled={batch.batchLines.length === 0 || analyzing}
          onPress={() => void handleAnalyze()}
        />
      }
    >
      {groups.length > 1 ? (
        <View style={styles.section}>
          <AppText variant="caption" tone="secondary" style={styles.bold}>
            {strings.editor.pasteSheet.targetGroup}
          </AppText>
          <View style={styles.chipsWrap}>
            {groups.map((group) => (
              <FilterChip
                key={group.localId}
                label={group.title.trim() || strings.editor.pasteSheet.defaultGroupLabel}
                selected={targetGroupId === group.localId}
                onPress={() => {
                  if (!analyzing) setTargetGroupId(group.localId);
                }}
              />
            ))}
          </View>
        </View>
      ) : null}

      <TextInput
        autoFocus
        accessibilityLabel={strings.editor.pasteSheet.title}
        value={text}
        editable={!analyzing}
        onChangeText={setText}
        placeholder={strings.editor.pasteSheet.placeholder}
        placeholderTextColor={tokens.textSecondary}
        multiline
        numberOfLines={7}
        textAlignVertical="top"
        style={[
          styles.pasteInput,
          {
            backgroundColor: tokens.card,
            color: tokens.text,
            borderColor: tokens.hairline,
          },
        ]}
      />

      {batch.skippedHeadings > 0 ? (
        <AppText variant="caption" tone="secondary">
          {strings.editor.pasteSheet.headingsSkipped(batch.skippedHeadings)}
        </AppText>
      ) : null}

      {batch.remainingCount > 0 ? (
        <AppText variant="caption" tone="olive" style={styles.bold}>
          {strings.editor.pasteSheet.remainingNotice(batch.remainingCount)}
        </AppText>
      ) : null}
    </TaskModal>
  );
};

export const UnitPickerModal = ({
  visible,
  title,
  language,
  units,
  selectedUnitId,
  selectedUnitRaw,
  allowCustom,
  packOnly,
  onSelect,
  onClose,
}: {
  readonly visible: boolean;
  readonly title: string;
  readonly language: string;
  readonly units: readonly Unit[];
  readonly selectedUnitId: string | null;
  readonly selectedUnitRaw: string | null;
  readonly allowCustom: boolean;
  readonly packOnly: boolean;
  readonly onSelect: (unitId: string | null, unitRaw: string | null) => void;
  readonly onClose: () => void;
}) => {
  const tokens = useTokens();
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (visible) setQuery("");
  }, [visible]);

  const normQuery = normalizeFilter(query);

  const filteredUnits = useMemo(() => {
    const base = packOnly ? units.filter((u) => PACK_UNIT_IDS.has(u.id)) : units;
    if (normQuery === "") return base;
    return base.filter((unit) => {
      if (normalizeFilter(unit.id).includes(normQuery)) return true;
      return unit.aliases.some((alias) => normalizeFilter(alias.text).includes(normQuery));
    });
  }, [units, packOnly, normQuery]);

  const grouped = useMemo(
    () =>
      DIMENSION_ORDER.map((dim) => ({
        dimension: dim,
        items: filteredUnits.filter((u) => u.dimension === dim),
      })).filter((g) => g.items.length > 0),
    [filteredUnits],
  );

  const trimmedQuery = query.trim();

  return (
    <TaskModal visible={visible} title={title} onClose={onClose}>
      <View
        style={[
          styles.searchBox,
          { backgroundColor: tokens.background, borderColor: tokens.hairline },
        ]}
      >
        <Icon name="search" size={16} color={tokens.textSecondary} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={strings.editor.unitSheet.searchPlaceholder}
          placeholderTextColor={tokens.textSecondary}
          style={[styles.searchInput, { color: tokens.text }]}
        />
        {query !== "" ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={strings.search.clearRecent}
            onPress={() => setQuery("")}
            hitSlop={14}
          >
            <Icon name="x" size={16} color={tokens.textSecondary} />
          </Pressable>
        ) : null}
      </View>

      <View style={styles.list}>
        <Pressable
          onPress={() => {
            onSelect(null, null);
            onClose();
          }}
          style={({ pressed }) => [
            styles.optionRow,
            {
              backgroundColor:
                selectedUnitId === null && !selectedUnitRaw ? tokens.oliveTint : tokens.background,
              opacity: pressed ? 0.8 : 1,
            },
          ]}
        >
          <AppText
            tone={selectedUnitId === null && !selectedUnitRaw ? "olive" : "secondary"}
            style={selectedUnitId === null && !selectedUnitRaw ? styles.bold : undefined}
          >
            {strings.editor.unitSheet.noUnit}
          </AppText>
          {selectedUnitId === null && !selectedUnitRaw ? (
            <Icon name="check" size={18} color={tokens.oliveText} />
          ) : null}
        </Pressable>

        {allowCustom && trimmedQuery !== "" ? (
          <Pressable
            onPress={() => {
              onSelect(null, trimmedQuery);
              onClose();
            }}
            style={({ pressed }) => [
              styles.optionRow,
              {
                backgroundColor: tokens.mintTint,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <AppText tone="mint" style={styles.bold}>
              {strings.editor.unitSheet.customOption(trimmedQuery)}
            </AppText>
            <Icon name="plus" size={16} color={tokens.mintText} />
          </Pressable>
        ) : null}
      </View>

      {grouped.length === 0 ? (
        <AppText tone="secondary">{strings.editor.unitSheet.noMatch}</AppText>
      ) : null}
      {grouped.map((group) => (
        <View key={group.dimension} style={styles.section}>
          <AppText variant="caption" tone="secondary" style={styles.bold}>
            {strings.editor.unitDimensions[group.dimension]}
          </AppText>
          <View style={styles.chipsWrap}>
            {group.items.map((unit) => {
              const label = unitDisplayLabel(unit, language) ?? unit.id;
              return (
                <FilterChip
                  key={unit.id}
                  label={label}
                  selected={selectedUnitId === unit.id}
                  onPress={() => {
                    onSelect(unit.id, null);
                    onClose();
                  }}
                />
              );
            })}
          </View>
        </View>
      ))}
    </TaskModal>
  );
};

export const CatalogMatchModal = ({
  visible,
  language,
  initialQuery,
  currentIngredientId,
  initialCandidates,
  onSelect,
  onClose,
}: {
  readonly visible: boolean;
  readonly language: string;
  readonly initialQuery: string;
  readonly currentIngredientId: string | null;
  readonly initialCandidates: readonly IngredientMatchCandidate[];
  readonly onSelect: (candidate: IngredientMatchCandidate | null) => void;
  readonly onClose: () => void;
}) => {
  const api = useApi();
  const tokens = useTokens();
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<readonly IngredientMatchCandidate[]>(initialCandidates);
  const [matched, setMatched] = useState(false);
  const [remember, setRemember] = useState(false);
  const [confirmation, setConfirmation] = useState<{
    name: string;
    target: IngredientMatchCandidate | null;
  } | null>(null);
  const cache = useQueryClient();
  const lang = catalogLangSchema.safeParse(language.toLowerCase().split("-")[0]).data ?? "und";
  const save = useMutation({
    mutationFn: (body: ReturnType<typeof rememberIngredient.body.parse>) =>
      api.call(rememberIngredient, { body }),
    retry: false,
    networkMode: "always",
    onSuccess: (candidate) => {
      void cache.invalidateQueries({ queryKey: ["shopping", "ingredients"] });
      onSelect(candidate);
      onClose();
    },
  });
  const validName = (name: string) =>
    canRememberIngredientName(name) &&
    rememberIngredient.body.safeParse({ name, lang, ingredientId: null }).success;
  const original = initialQuery.trim();
  const canLink = validName(original) && !ingredientRequiresReview(original);
  const canCreate =
    validName(query) &&
    normalizeIngredientAlias(parseIngredientLine(query, { language }).nameText) ===
      normalizeIngredientAlias(query);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setQuery(initialQuery);
    setRemember(false);
    setConfirmation(null);
    setResults(initialCandidates);
  }, [visible, initialQuery, initialCandidates]);

  useEffect(() => {
    if (!visible) return;
    setFailed(false);
    setMatched(false);
    const trimmed = query.trim();
    if (trimmed === "") {
      setResults(initialCandidates);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setResults([]);
    const timer = setTimeout(() => {
      void api
        .call(matchIngredients, { body: { lines: [trimmed], language } })
        .then((res) => {
          if (cancelled) return;
          const live = res.items[0]?.candidates ?? [];
          setMatched(!!res.items[0]?.bestMatchId);
          setResults(live);
        })
        .catch(() => {
          if (!cancelled) setFailed(true);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 240);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [visible, query, language, api, initialCandidates]);

  if (confirmation) {
    const { name, target } = confirmation;
    const cancel = () => {
      if (save.isPending) return;
      save.reset();
      setConfirmation(null);
    };
    return (
      <TaskModal
        visible={visible}
        title={target ? "Mémoriser ce nom" : "Nouvel ingrédient"}
        onClose={cancel}
      >
        <AppText style={styles.bold}>
          {target
            ? `Associer « ${name} » à « ${target.label} » ?`
            : `Ajouter « ${name} » au catalogue ?`}
        </AppText>
        <AppText tone="secondary">
          {target
            ? "Ce nom sera reconnu dans les prochaines recettes et dans les courses."
            : "Cet ingrédient pourra être réutilisé dans d’autres recettes. Les prix et les équivalences seront à renseigner."}
        </AppText>
        {save.isError ? (
          <AppText>
            {isApiError(save.error) && save.error.code === "CONFLICT"
              ? "Ce nom est déjà utilisé. Choisissez un nom plus précis."
              : "Enregistrement impossible. Vérifiez le nom et la connexion au serveur."}
          </AppText>
        ) : null}
        <Button
          label={
            save.isPending
              ? "Enregistrement…"
              : target
                ? "Mémoriser et associer"
                : "Ajouter et associer"
          }
          disabled={save.isPending}
          onPress={() => save.mutate({ name, lang, ingredientId: target?.id ?? null })}
        />
        <Button label="Retour" variant="secondary" disabled={save.isPending} onPress={cancel} />
      </TaskModal>
    );
  }
  return (
    <TaskModal
      visible={visible}
      title={strings.editor.catalogSheet.title}
      subtitle={strings.editor.catalogSheet.subtitle}
      onClose={onClose}
    >
      <View
        style={[
          styles.searchBox,
          { backgroundColor: tokens.background, borderColor: tokens.hairline },
        ]}
      >
        <Icon name="search" size={16} color={tokens.textSecondary} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={strings.editor.catalogSheet.searchPlaceholder}
          placeholderTextColor={tokens.textSecondary}
          style={[styles.searchInput, { color: tokens.text }]}
        />
        {loading ? <ActivityIndicator size="small" color={tokens.oliveText} /> : null}
      </View>

      <View style={styles.section}>
        <AppText variant="caption" tone="secondary" style={styles.bold}>
          {strings.editor.catalogSheet.suggestionsTitle}
        </AppText>
        {results.length === 0 && !loading ? (
          <AppText variant="secondary" tone="secondary">
            {failed ? strings.errors.NETWORK : strings.editor.catalogSheet.noResults}
          </AppText>
        ) : (
          <View style={styles.list}>
            {canLink &&
            results.some(
              (c) => normalizeIngredientAlias(c.label) !== normalizeIngredientAlias(original),
            ) ? (
              <FilterChip
                label={`Mémoriser « ${original} »`}
                selected={remember}
                onPress={() => setRemember(!remember)}
              />
            ) : null}
            {results.map((cand) => {
              const active = cand.id === currentIngredientId;
              return (
                <Pressable
                  key={cand.id}
                  onPress={() => {
                    if (
                      remember &&
                      canLink &&
                      normalizeIngredientAlias(cand.label) !== normalizeIngredientAlias(original)
                    ) {
                      save.reset();
                      setConfirmation({ name: original, target: cand });
                      return;
                    }
                    onSelect(cand);
                    onClose();
                  }}
                  style={({ pressed }) => [
                    styles.optionRow,
                    {
                      backgroundColor: active ? tokens.oliveTint : tokens.background,
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <View style={styles.candText}>
                    <AppText tone={active ? "olive" : "primary"} style={styles.bold}>
                      {cand.label}
                    </AppText>
                    {cand.categoryKey !== null ? (
                      <AppText variant="caption" tone="secondary">
                        {cand.categoryKey}
                      </AppText>
                    ) : null}
                  </View>
                  <View style={styles.candRight}>
                    {cand.exact ? (
                      <View style={[styles.exactPill, { backgroundColor: tokens.mintTint }]}>
                        <AppText variant="caption" tone="mint" style={styles.bold}>
                          {strings.editor.catalogSheet.exactBadge}
                        </AppText>
                      </View>
                    ) : null}
                    {active ? <Icon name="check" size={18} color={tokens.oliveText} /> : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>

      {canCreate && !loading && !failed && !matched && !results.some((c) => c.exact) ? (
        <Button
          label={`Créer « ${query.trim()} »`}
          icon="plus"
          variant="secondary"
          onPress={() => {
            save.reset();
            setConfirmation({ name: query.trim(), target: null });
          }}
        />
      ) : null}
      {currentIngredientId !== null ? (
        <Button
          label={strings.editor.catalogSheet.clearMatch}
          variant="secondary"
          onPress={() => {
            onSelect(null);
            onClose();
          }}
        />
      ) : null}
    </TaskModal>
  );
};

const styles = StyleSheet.create({
  section: { gap: 10 },
  list: { gap: 8 },
  chipsWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  bold: { fontWeight: "700" },
  pasteInput: {
    minHeight: 160,
    borderRadius: 18,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    fontSize: 15,
    lineHeight: 22,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 44,
    borderRadius: radii.capsule,
    paddingHorizontal: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  searchInput: { flex: 1, fontSize: 15 },
  optionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 46,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 16,
    gap: 10,
  },
  candText: { flex: 1, gap: 2 },
  candRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  exactPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radii.capsule,
  },
});
