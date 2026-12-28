import type { CollectionSummary, Season, TagSummary } from "@forkcast/core/contracts";
import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { strings } from "../../lib/strings";
import { AppText, Button, FilterChip, Icon, radii, TaskModal, useTokens } from "../../ui";

export const CollectionsPickerModal = ({
  visible,
  collections,
  selectedIds,
  saving,
  failed,
  onToggle,
  onClose,
}: {
  readonly visible: boolean;
  readonly collections: readonly CollectionSummary[];
  readonly selectedIds: ReadonlySet<string>;
  readonly saving: boolean;
  readonly failed: boolean;
  readonly onToggle: (collectionId: string) => void;
  readonly onClose: () => void;
}) => {
  const tokens = useTokens();
  return (
    <TaskModal
      visible={visible}
      title={strings.recipe.collectionsTitle}
      onClose={onClose}
      footer={<Button label={strings.library.done} onPress={onClose} />}
    >
      <View style={styles.list}>
        {collections.length === 0 ? (
          <AppText variant="secondary" tone="secondary">
            {strings.library.collectionEmptyHint}
          </AppText>
        ) : (
          collections.map((collection) => {
            const active = selectedIds.has(collection.id);
            return (
              <Pressable
                key={collection.id}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: active, disabled: saving }}
                disabled={saving}
                onPress={() => onToggle(collection.id)}
                style={({ pressed }) => [
                  styles.row,
                  {
                    backgroundColor: active ? tokens.oliveTint : tokens.background,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
              >
                <View style={styles.rowLeft}>
                  <Text style={styles.emoji}>{collection.emoji ?? "📁"}</Text>
                  <AppText
                    variant="body"
                    style={[{ flexShrink: 1 }, active ? styles.bold : undefined]}
                  >
                    {collection.name}
                  </AppText>
                </View>
                {active ? <Icon name="check" size={18} color={tokens.oliveText} /> : null}
              </Pressable>
            );
          })
        )}
      </View>
      {failed ? <AppText tone="coral">{strings.errors.generic}</AppText> : null}
    </TaskModal>
  );
};

export const TagsPickerModal = ({
  visible,
  tags,
  selectedIds,
  saving,
  failed,
  onToggle,
  onCreateTag,
  onClose,
}: {
  readonly visible: boolean;
  readonly tags: readonly TagSummary[];
  readonly selectedIds: ReadonlySet<string>;
  readonly saving: boolean;
  readonly failed: boolean;
  readonly onToggle: (tagId: string) => void;
  readonly onCreateTag: (name: string, success: () => void) => void;
  readonly onClose: () => void;
}) => {
  const tokens = useTokens();
  const [draft, setDraft] = useState("");
  const seasons = tags.filter((tag) => tag.kind === "season");
  const userTags = tags.filter((tag) => tag.kind === "user");

  const submit = () => {
    const trimmed = draft.trim();
    if (saving || trimmed === "") return;
    onCreateTag(trimmed, () => setDraft(""));
  };

  return (
    <TaskModal
      visible={visible}
      title={strings.recipe.tagsTitle}
      onClose={onClose}
      footer={<Button label={strings.library.done} onPress={onClose} />}
    >
      <View style={styles.createRow}>
        <TextInput
          value={draft}
          editable={!saving}
          onChangeText={setDraft}
          onSubmitEditing={submit}
          placeholder={strings.recipe.createTagPlaceholder}
          placeholderTextColor={tokens.textSecondary}
          style={[
            styles.input,
            {
              backgroundColor: tokens.background,
              color: tokens.text,
              borderColor: tokens.hairline,
            },
          ]}
        />
        <Button
          label={strings.library.collectionCreate}
          disabled={saving || draft.trim() === ""}
          onPress={submit}
        />
      </View>

      {seasons.length > 0 ? (
        <View style={styles.group}>
          <AppText variant="caption" tone="secondary" style={styles.bold}>
            {strings.library.filterSeason}
          </AppText>
          <View style={styles.chipsWrap}>
            {seasons.map((tag) => {
              const label =
                tag.name in strings.seasons ? strings.seasons[tag.name as Season] : tag.name;
              return (
                <FilterChip
                  key={tag.id}
                  label={label}
                  selected={selectedIds.has(tag.id)}
                  onPress={() => {
                    if (!saving) onToggle(tag.id);
                  }}
                />
              );
            })}
          </View>
        </View>
      ) : null}

      {userTags.length > 0 ? (
        <View style={styles.group}>
          <AppText variant="caption" tone="secondary" style={styles.bold}>
            {strings.recipe.tagsTitle}
          </AppText>
          <View style={styles.chipsWrap}>
            {userTags.map((tag) => (
              <FilterChip
                key={tag.id}
                label={tag.name}
                selected={selectedIds.has(tag.id)}
                onPress={() => {
                  if (!saving) onToggle(tag.id);
                }}
              />
            ))}
          </View>
        </View>
      ) : null}

      {failed ? <AppText tone="coral">{strings.errors.generic}</AppText> : null}
    </TaskModal>
  );
};

export const LogCookModal = ({
  visible,
  initialRating,
  servings,
  saving,
  failed,
  onSave,
  onClose,
}: {
  readonly visible: boolean;
  readonly initialRating: number | null;
  readonly servings: number | null;
  readonly saving: boolean;
  readonly failed: boolean;
  readonly onSave: (input: {
    rating: number | null;
    note: string | null;
    servings: number | null;
  }) => void;
  readonly onClose: () => void;
}) => {
  const tokens = useTokens();
  const [rating, setRating] = useState<number | null>(initialRating);
  const [note, setNote] = useState("");

  const submit = () => {
    onSave({
      rating,
      note: note.trim() === "" ? null : note.trim(),
      servings,
    });
  };

  return (
    <TaskModal
      visible={visible}
      title={strings.recipe.logCookNow}
      onClose={onClose}
      footer={
        <Button
          label={saving ? strings.cooking.savingLog : strings.cooking.saveLog}
          disabled={saving}
          onPress={submit}
        />
      }
    >
      <View style={styles.group}>
        <AppText variant="secondary" tone="secondary" style={styles.bold}>
          {strings.cooking.ratingLabel}
        </AppText>
        <View style={styles.starsRow}>
          {[1, 2, 3, 4, 5].map((value) => {
            const filled = rating !== null && value <= rating;
            return (
              <Pressable
                key={value}
                onPress={() => setRating(rating === value ? null : value)}
                accessibilityRole="button"
                accessibilityLabel={strings.library.rating(value)}
                accessibilityState={{ selected: rating === value }}
                disabled={saving}
                style={styles.starButton}
              >
                <Icon
                  name={filled ? "starFilled" : "star"}
                  size={30}
                  color={filled ? tokens.coral : tokens.textSecondary}
                />
              </Pressable>
            );
          })}
        </View>
      </View>

      <TextInput
        value={note}
        maxLength={2000}
        editable={!saving}
        onChangeText={setNote}
        placeholder={strings.cooking.notePlaceholder}
        placeholderTextColor={tokens.textSecondary}
        multiline
        numberOfLines={3}
        style={[
          styles.noteInput,
          { backgroundColor: tokens.background, color: tokens.text, borderColor: tokens.hairline },
        ]}
      />

      {failed ? <AppText tone="coral">{strings.errors.generic}</AppText> : null}
    </TaskModal>
  );
};

const styles = StyleSheet.create({
  list: { gap: 10 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 18,
  },
  rowLeft: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
  emoji: { fontSize: 18 },
  bold: { fontWeight: "700" },
  group: { gap: 10 },
  chipsWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  createRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  input: {
    flex: 1,
    height: 44,
    borderRadius: radii.capsule,
    paddingHorizontal: 14,
    borderWidth: StyleSheet.hairlineWidth,
    fontSize: 15,
  },
  starsRow: { flexDirection: "row", gap: 8 },
  starButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  noteInput: {
    minHeight: 88,
    borderRadius: 18,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    textAlignVertical: "top",
    fontSize: 15,
  },
});
