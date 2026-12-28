import {
  type CollectionSummary,
  RECIPE_SORTS,
  type RecipeSort,
  SEASONS,
  type Season,
  type TagSummary,
} from "@forkcast/core/contracts";
import { type ReactNode, useState } from "react";
import { Alert, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { strings } from "../../lib/strings";
import {
  AppText,
  Button,
  Icon,
  ListGroupBox,
  ListRow,
  Tactile,
  TaskModal,
  useTokens,
} from "../../ui";
import type { LibraryFilters } from "./queries";

const SORT_OPTIONS: readonly RecipeSort[] = [
  RECIPE_SORTS.RECENT,
  RECIPE_SORTS.TITLE,
  RECIPE_SORTS.RATING,
  RECIPE_SORTS.QUICKEST,
  RECIPE_SORTS.COOKED,
];

const TIME_CHOICES: readonly (number | null)[] = [null, 15, 30, 45, 60];
const RATING_CHOICES: readonly (number | null)[] = [null, 3, 4, 5];
const SEASON_CHOICES: readonly Season[] = [
  SEASONS.SPRING,
  SEASONS.SUMMER,
  SEASONS.AUTUMN,
  SEASONS.WINTER,
];

function FilterChoice<T extends string | number | null>({
  title,
  values,
  value,
  label,
  onSelect,
}: {
  title: string;
  values: readonly T[];
  value: T | null;
  label: (option: T) => string;
  onSelect: (option: T) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const t = useTokens();
  if (!values.length) return null;
  const current = values.find((entry) => entry === value);
  return (
    <>
      <ListRow
        title={title}
        {...(current == null ? {} : { description: label(current) })}
        trailing={
          <Icon name={expanded ? "chevronUp" : "chevronDown"} color={t.oliveText} size={19} />
        }
        onPress={() => setExpanded(!expanded)}
      />
      {expanded ? (
        <View style={[styles.choices, { backgroundColor: t.subtle }]}>
          {values.map((entry) => (
            <Tactile
              key={String(entry)}
              accessibilityState={{ selected: entry === value }}
              style={styles.option}
              onPress={() => {
                onSelect(entry);
                setExpanded(false);
              }}
            >
              <AppText style={{ flex: 1 }}>{label(entry)}</AppText>
              {entry === value ? <Icon name="check" color={t.oliveText} size={20} /> : null}
            </Tactile>
          ))}
        </View>
      ) : null}
    </>
  );
}

export const FilterModal = ({
  visible,
  filters,
  onSort,
  afterClose,
  cuisines,
  tags,
  children,
  onChange,
  onApply,
  onClear,
  onClose,
}: {
  readonly visible: boolean;
  readonly filters: LibraryFilters;
  readonly afterClose?: () => void;
  readonly onSort?: (sort: RecipeSort) => void;
  readonly cuisines: readonly string[];
  readonly tags: readonly TagSummary[];
  readonly children?: ReactNode;
  readonly onChange: (patch: Partial<LibraryFilters>) => void;
  readonly onApply: () => void;
  readonly onClear: () => void;
  readonly onClose: () => void;
}) => {
  const dismiss = () => {
    onClose();
    if (Platform.OS === "android") afterClose?.();
  };
  const userTags = tags.filter((tag) => tag.kind === "user");
  return (
    <TaskModal
      visible={visible}
      title={onSort ? strings.library.filterSort : strings.library.filterTitle}
      onClose={dismiss}
      onDismiss={afterClose}
      footer={
        <View style={styles.footerActions}>
          <Button label={strings.library.clearAll} variant="tertiary" onPress={onClear} />
          <View style={{ flexGrow: 1, flexBasis: 146 }}>
            <Button
              label={strings.library.applyFilters}
              onPress={() => {
                onApply();
                dismiss();
              }}
            />
          </View>
        </View>
      }
    >
      <ListGroupBox>
        {onSort ? (
          <FilterChoice
            title={strings.library.sortTitle}
            values={SORT_OPTIONS}
            value={filters.sort}
            label={(sort) => strings.library.sorts[sort]}
            onSelect={onSort}
          />
        ) : null}
        <FilterChoice
          title={strings.library.filterTime}
          values={TIME_CHOICES}
          value={filters.maxTime}
          label={(minutes) =>
            minutes === null ? strings.library.filterTimeAny : strings.minutes(minutes)
          }
          onSelect={(maxTime) => onChange({ maxTime })}
        />
        <FilterChoice<Season>
          title={strings.library.filterSeason}
          values={SEASON_CHOICES}
          value={filters.season}
          label={(season) => strings.seasons[season]}
          onSelect={(season) => onChange({ season: filters.season === season ? null : season })}
        />
        <FilterChoice<string>
          title={strings.library.filterCuisine}
          values={cuisines}
          value={filters.cuisine}
          label={(cuisine) => cuisine}
          onSelect={(cuisine) =>
            onChange({ cuisine: filters.cuisine === cuisine ? null : cuisine })
          }
        />
        <FilterChoice
          title={strings.library.filterRating}
          values={RATING_CHOICES}
          value={filters.minRating}
          label={(min) =>
            min === null ? strings.library.filterTimeAny : strings.recipe.ratingOutOfFive(min)
          }
          onSelect={(minRating) => onChange({ minRating })}
        />
        <FilterChoice<string>
          title={strings.library.filterTags}
          values={userTags.map((tag) => tag.id)}
          value={filters.tagId}
          label={(id) => {
            const tag = userTags.find((entry) => entry.id === id);
            return tag ? `${tag.name} · ${tag.recipeCount}` : strings.library.tag;
          }}
          onSelect={(tagId) => onChange({ tagId: filters.tagId === tagId ? null : tagId })}
        />
      </ListGroupBox>
      {children}
    </TaskModal>
  );
};

const QUICK_EMOJIS = ["🍝", "🥗", "🍰", "⚡", "🌶️", "🍲", "🇫🇮", "🥖"] as const;

export const ManageCollectionsModal = ({
  visible,
  collections,
  selected,
  onSelect,
  creating,
  failed,
  onCreate,
  onDelete,
  onClose,
}: {
  readonly visible: boolean;
  readonly collections: readonly CollectionSummary[];
  readonly selected: string | null;
  readonly onSelect: (id: string | null) => void;
  readonly creating: boolean;
  readonly failed: boolean;
  readonly onCreate: (input: { name: string; emoji: string | null }, success: () => void) => void;
  readonly onDelete: (id: string) => void;
  readonly onClose: () => void;
}) => {
  const tokens = useTokens();
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("");
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState("");
  const showForm = adding || collections.length === 0;
  const matches = collections.filter((entry) =>
    entry.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const close = () => {
    setSearch("");
    onClose();
  };

  const submit = () => {
    const trimmed = name.trim();
    if (creating || trimmed === "") return;
    onCreate({ name: trimmed, emoji: emoji || null }, () => {
      setName("");
      setEmoji("");
      setAdding(false);
      setSearch("");
    });
  };

  return (
    <TaskModal
      visible={visible}
      title={strings.library.collectionsModalTitle}
      onClose={close}
      footer={
        showForm ? (
          <Button
            label={creating ? strings.loading : strings.library.collectionCreate}
            disabled={creating || name.trim() === ""}
            onPress={submit}
          />
        ) : (
          <Button
            icon="plus"
            label={strings.library.createCollection}
            onPress={() => setAdding(true)}
          />
        )
      }
    >
      {showForm ? (
        <View style={styles.section}>
          <View style={styles.createRow}>
            <AppText variant="section" style={{ flex: 1 }}>
              {strings.library.createCollection}
            </AppText>
            {collections.length ? (
              <Button
                variant="tertiary"
                label={strings.library.cancel}
                onPress={() => setAdding(false)}
              />
            ) : null}
          </View>
          {!collections.length ? (
            <AppText tone="secondary">{strings.library.collectionHelp}</AppText>
          ) : null}
          <TextInput
            editable={!creating}
            autoFocus={adding}
            value={name}
            maxLength={80}
            accessibilityLabel={strings.library.collectionNamePlaceholder}
            onChangeText={setName}
            placeholder={strings.library.collectionNamePlaceholder}
            placeholderTextColor={tokens.textSecondary}
            onSubmitEditing={submit}
            style={[styles.textInput, { backgroundColor: tokens.card, color: tokens.text }]}
          />
          <View style={styles.emojiRow}>
            {QUICK_EMOJIS.map((item) => (
              <Pressable
                key={item}
                accessibilityRole="button"
                accessibilityLabel={item}
                accessibilityState={{ selected: emoji === item }}
                onPress={() => setEmoji(emoji === item ? "" : item)}
                style={[
                  styles.emojiPill,
                  {
                    backgroundColor: emoji === item ? tokens.oliveTint : tokens.card,
                    borderColor: emoji === item ? tokens.oliveText : "transparent",
                  },
                ]}
              >
                <Text style={styles.emojiText}>{item}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : (
        <TextInput
          accessibilityLabel={strings.library.searchCollections}
          autoCorrect={false}
          clearButtonMode="while-editing"
          value={search}
          onChangeText={setSearch}
          placeholder={strings.library.searchCollections}
          placeholderTextColor={tokens.textSecondary}
          style={[styles.textInput, { backgroundColor: tokens.card, color: tokens.text }]}
        />
      )}
      {failed ? <AppText tone="coral">{strings.errors.generic}</AppText> : null}
      {!showForm && matches.length === 0 ? (
        <AppText tone="secondary">{strings.library.noCollections}</AppText>
      ) : null}
      <View>
        {!showForm &&
          matches.map((collection) => (
            <View
              key={collection.id}
              style={[styles.collectionRow, { borderBottomColor: tokens.hairline }]}
            >
              <Tactile
                style={styles.collectionInfo}
                accessibilityState={{ selected: selected === collection.id }}
                onPress={() => {
                  setSearch("");
                  onSelect(collection.id === selected ? null : collection.id);
                }}
              >
                {collection.emoji ? (
                  <Text style={styles.emojiText}>{collection.emoji}</Text>
                ) : (
                  <Icon name="folder" size={24} color={tokens.oliveText} />
                )}
                <View style={styles.collectionText}>
                  <AppText style={styles.bold}>{collection.name}</AppText>
                  <AppText variant="secondary" tone="secondary">
                    {strings.library.collectionCount(collection.recipeCount)}
                  </AppText>
                </View>
                <Icon
                  name={collection.id === selected ? "check" : "chevronRight"}
                  size={20}
                  color={tokens.oliveText}
                />
              </Tactile>
              <Pressable
                onPress={() => {
                  if (Platform.OS === "web") {
                    const ok =
                      typeof globalThis.confirm === "function"
                        ? globalThis.confirm(
                            `${strings.library.collectionDeleteConfirm}\n${strings.library.collectionDeleteBody}`,
                          )
                        : true;
                    if (ok) onDelete(collection.id);
                    return;
                  }
                  Alert.alert(
                    strings.library.collectionDeleteConfirm,
                    strings.library.collectionDeleteBody,
                    [
                      { text: strings.library.cancel, style: "cancel" },
                      {
                        text: strings.library.delete,
                        style: "destructive",
                        onPress: () => onDelete(collection.id),
                      },
                    ],
                  );
                }}
                accessibilityRole="button"
                accessibilityLabel={`${strings.library.delete} ${collection.name}`}
                style={styles.trashBtn}
              >
                <Icon name="trash" size={19} color={tokens.textSecondary} />
              </Pressable>
            </View>
          ))}
      </View>
    </TaskModal>
  );
};

const styles = StyleSheet.create({
  section: { gap: 12 },
  choices: { paddingHorizontal: 18, paddingVertical: 6 },
  option: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 46 },
  bold: { fontWeight: "700" },
  footerActions: {
    flexWrap: "wrap",
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
    marginTop: 4,
  },
  emojiRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  emojiPill: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  emojiText: { fontSize: 18 },
  createRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  textInput: { minHeight: 48, borderRadius: 16, paddingHorizontal: 14, fontSize: 17 },
  collectionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  collectionInfo: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    flex: 1,
    paddingVertical: 12,
  },
  collectionText: { flex: 1, gap: 2 },
  trashBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
});
