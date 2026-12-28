import type { Unit } from "@forkcast/core/contracts";

import { type ComponentRef, memo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { strings } from "../../lib/strings";
import { AppText, FilterChip, Icon, QuantityChip, radii, Tactile, useTokens } from "../../ui";
import { feedback } from "../../ui/feedback";
import { unitDisplayLabel } from "./display";
import {
  type EditorAction,
  type EditorGroup,
  type EditorLine,
  type EditorValidationErrors,
  isLineBlank,
} from "./editor-state";

interface EditorIngredientsProps {
  readonly groups: readonly EditorGroup[];
  readonly language: string;
  readonly unitsMap: ReadonlyMap<string, Unit>;
  readonly unitsList: readonly Unit[];
  readonly errors: EditorValidationErrors | null;
  readonly recordRow: (id: string, y: number) => void;
  readonly editingLineId: string | null;
  readonly submitting: boolean;
  readonly onSetEditingLineId: (lineId: string | null) => void;
  readonly onOpenPaste: (groupId: string) => void;
  readonly onOpenUnitPicker: (kind: "unit" | "pack", groupId: string, lineId: string) => void;
  readonly onOpenCatalogPicker: (groupId: string, lineId: string) => void;
  readonly dispatch: (action: EditorAction) => void;
}

const lineUnitPillText = (
  line: EditorLine,
  unitsMap: ReadonlyMap<string, Unit>,
  language: string,
): string | null => {
  if (line.unitId !== null) {
    const unit = unitsMap.get(line.unitId);
    return unitDisplayLabel(unit, language) ?? line.unitId;
  }
  const raw = line.unitRaw?.trim() ?? "";
  return raw === "" ? null : raw;
};

const packUnitPillText = (
  packUnitId: string | null,
  unitsMap: ReadonlyMap<string, Unit>,
  language: string,
): string | null => {
  if (packUnitId === null) return null;
  const unit = unitsMap.get(packUnitId);
  return unitDisplayLabel(unit, language) ?? packUnitId;
};

const formatScanQuantity = (
  line: EditorLine,
  unitLabel: string | null,
  packUnitLabel: string | null,
): string | null => {
  const qty = line.quantityText.trim();
  const pack = line.packSizeText.trim();
  if (qty === "") {
    if (unitLabel === null) return null;
    return line.qtyOrigin === "estimated" ? `≈ ${unitLabel}` : unitLabel;
  }
  let base: string;
  if (pack !== "") {
    const packPart = packUnitLabel ? `${pack} ${packUnitLabel}` : pack;
    base = unitLabel ? `${qty} × ${packPart} ${unitLabel}` : `${qty} × ${packPart}`;
  } else {
    base = unitLabel ? `${qty} ${unitLabel}` : qty;
  }
  return line.qtyOrigin === "estimated" ? `≈ ${base}` : base;
};

export const QuickAddRow = memo(
  ({
    groupId,
    draft,
    unitsList,
    submitting,
    onCommit,
    autoFocus = false,
    dispatch,
  }: {
    readonly groupId: string;
    readonly draft: string;
    readonly unitsList: readonly Unit[];
    readonly submitting: boolean;
    readonly autoFocus?: boolean;
    readonly onCommit?: () => void;
    readonly dispatch: (action: EditorAction) => void;
  }) => {
    const tokens = useTokens();
    const inputRef = useRef<ComponentRef<typeof TextInput> | null>(null);

    const submit = () => {
      if (submitting) return;
      const trimmed = draft.trim();
      if (trimmed === "") return;
      dispatch({ type: "COMMIT_QUICK_ADD", groupId, units: unitsList });
      feedback("selection");
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        onCommit?.();
      });
    };

    return (
      <View style={styles.quickAddRow}>
        <TextInput
          ref={inputRef}
          autoFocus={autoFocus}
          multiline
          value={draft}
          editable={!submitting}
          onChangeText={(text) => dispatch({ type: "SET_QUICK_ADD", groupId, text })}
          onSubmitEditing={submit}
          submitBehavior="submit"
          returnKeyType="next"
          accessibilityLabel={strings.editor.actions.addIngredient}
          placeholder={strings.editor.fields.quickAddPlaceholder}
          placeholderTextColor={tokens.textSecondary}
          style={[
            styles.quickAddInput,
            {
              backgroundColor: tokens.card,
              color: tokens.text,
              borderColor: tokens.hairline,
            },
          ]}
        />
        <Pressable
          disabled={submitting || draft.trim() === ""}
          onPress={submit}
          accessibilityRole="button"
          accessibilityLabel={strings.editor.actions.quickAddSubmit}
          style={({ pressed }) => [
            styles.quickAddBtn,
            {
              backgroundColor: draft.trim() === "" ? tokens.hairline : tokens.olive,
              opacity: submitting ? 0.5 : pressed ? 0.8 : 1,
            },
          ]}
        >
          <Icon
            name="plus"
            size={18}
            color={draft.trim() === "" ? tokens.textSecondary : tokens.onOlive}
          />
        </Pressable>
      </View>
    );
  },
);

export const EditorIngredientsSection = memo(
  ({
    groups,
    language,
    unitsMap,
    unitsList,
    errors,
    recordRow,
    editingLineId,
    submitting,
    onSetEditingLineId,
    onOpenPaste,
    onOpenUnitPicker,
    onOpenCatalogPicker,
    dispatch,
  }: EditorIngredientsProps) => {
    const tokens = useTokens();
    const [advancedId, setAdvancedId] = useState<string | null>(null);
    const quantities = useRef(new Map<string, ComponentRef<typeof TextInput>>());

    return (
      <View style={styles.section}>
        <View style={styles.sectionHeaderRow}>
          <AppText variant="secondary" tone="secondary" style={styles.flex1}>
            {strings.editor.ingredientCount(
              groups.reduce(
                (sum, group) => sum + group.lines.filter((line) => !isLineBlank(line)).length,
                0,
              ),
            )}
          </AppText>
          <Pressable
            disabled={submitting}
            onPress={() => onOpenPaste(groups[0]?.localId ?? "")}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.pastePill,
              {
                backgroundColor: tokens.oliveTint,
                opacity: submitting ? 0.5 : pressed ? 0.75 : 1,
              },
            ]}
          >
            <Icon name="clipboard" size={19} color={tokens.oliveText} />
            <AppText variant="secondary" tone="olive" style={styles.bold}>
              {strings.editor.actions.pasteList}
            </AppText>
          </Pressable>
        </View>

        {errors?.groupsLimit ? (
          <AppText variant="caption" tone="coral">
            {strings.editor.validation[errors.groupsLimit]}
          </AppText>
        ) : null}

        {groups.map((group, groupIndex) => {
          const groupErr = errors?.groups[group.localId];
          const showGroupHeader = groups.length > 1 || group.title.trim() !== "";
          return (
            <View
              key={group.localId}
              onLayout={(e) => recordRow(group.localId, e.nativeEvent.layout.y)}
              style={styles.groupBox}
            >
              {showGroupHeader ? (
                <View style={styles.groupHeaderRow}>
                  <TextInput
                    accessibilityLabel={strings.editor.fields.groupTitlePlaceholder}
                    value={group.title}
                    editable={!submitting}
                    onChangeText={(title) =>
                      dispatch({ type: "UPDATE_GROUP_TITLE", groupId: group.localId, title })
                    }
                    placeholder={strings.editor.fields.groupTitlePlaceholder}
                    placeholderTextColor={tokens.textSecondary}
                    style={[
                      styles.groupTitleInput,
                      {
                        color: tokens.text,
                        borderColor: groupErr?.title ? tokens.coral : "transparent",
                      },
                    ]}
                  />
                  {groups.length > 1 ? (
                    <View style={styles.iconActionRow}>
                      <Pressable
                        disabled={groupIndex === 0 || submitting}
                        onPress={() =>
                          dispatch({
                            type: "MOVE_GROUP",
                            groupId: group.localId,
                            direction: "up",
                          })
                        }
                        accessibilityRole="button"
                        accessibilityLabel={strings.editor.actions.moveUp}
                        style={[styles.iconBtn, { opacity: groupIndex === 0 ? 0.35 : 1 }]}
                      >
                        <Icon name="chevronUp" size={16} color={tokens.textSecondary} />
                      </Pressable>
                      <Pressable
                        disabled={groupIndex === groups.length - 1 || submitting}
                        onPress={() =>
                          dispatch({
                            type: "MOVE_GROUP",
                            groupId: group.localId,
                            direction: "down",
                          })
                        }
                        accessibilityRole="button"
                        accessibilityLabel={strings.editor.actions.moveDown}
                        style={[
                          styles.iconBtn,
                          { opacity: groupIndex === groups.length - 1 ? 0.35 : 1 },
                        ]}
                      >
                        <Icon name="chevronDown" size={16} color={tokens.textSecondary} />
                      </Pressable>
                      <Pressable
                        disabled={submitting}
                        onPress={() => {
                          feedback("selection");
                          dispatch({ type: "REMOVE_GROUP", groupId: group.localId });
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={strings.editor.actions.removeGroup}
                        style={styles.iconBtn}
                      >
                        <Icon name="trash" size={16} color={tokens.coralText} />
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              ) : null}

              {groupErr?.title ? (
                <AppText variant="caption" tone="coral">
                  {strings.editor.validation[groupErr.title]}
                </AppText>
              ) : null}
              {groupErr?.linesLimit ? (
                <AppText variant="caption" tone="coral">
                  {strings.editor.validation[groupErr.linesLimit]}
                </AppText>
              ) : null}

              {group.lines.map((line, lineIndex) => {
                const lineErr = errors?.lines[line.localId];
                const isEstimated = line.qtyOrigin === "estimated";
                const unitLabelText = lineUnitPillText(line, unitsMap, language);
                const packUnitText = packUnitPillText(line.packUnitId, unitsMap, language);
                const scanQty = formatScanQuantity(line, unitLabelText, packUnitText);
                const displayName =
                  line.nameText.trim() || strings.editor.fields.ingredientPlaceholder;

                const isEditing = editingLineId === line.localId;
                const expanded =
                  advancedId === line.localId || Boolean(lineErr?.packSize || lineErr?.note);
                if (group.lines.length === 1 && isLineBlank(line) && !isEditing && !lineErr)
                  return null;
                if (!isEditing) {
                  const meta = [
                    line.note.trim(),
                    line.optional ? strings.recipe.optional : null,
                    line.matchedLabel,
                    line.matchStatus === "ambiguous"
                      ? strings.editor.actions.catalogAmbiguous
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <View
                      key={line.localId}
                      onLayout={(e) => recordRow(line.localId, e.nativeEvent.layout.y)}
                      style={[styles.scanRow, { borderBottomColor: tokens.hairline }]}
                    >
                      <Tactile
                        disabled={submitting}
                        onPress={() => onSetEditingLineId(line.localId)}
                        accessibilityLabel={strings.editor.actions.editIngredient(
                          [displayName, scanQty, meta].filter(Boolean).join(", "),
                        )}
                        style={styles.scanRowMain}
                      >
                        <View style={styles.flex1}>
                          <AppText tone={lineErr ? "coral" : "primary"}>{displayName}</AppText>
                          {meta ? (
                            <AppText variant="caption" tone="secondary">
                              {meta}
                            </AppText>
                          ) : null}
                          {lineErr ? (
                            <AppText variant="caption" tone="coral">
                              {strings.editor.validation.fixErrors}
                            </AppText>
                          ) : null}
                        </View>
                        {scanQty ? <QuantityChip text={scanQty} estimated={isEstimated} /> : null}
                        {!isEstimated ? (
                          <Icon name="chevronRight" color={tokens.textSecondary} size={16} />
                        ) : null}
                      </Tactile>
                      {isEstimated ? (
                        <Pressable
                          disabled={submitting}
                          onPress={() => {
                            feedback("selection");
                            dispatch({
                              type: "CONFIRM_LINE_ESTIMATE",
                              groupId: group.localId,
                              lineId: line.localId,
                            });
                          }}
                          accessibilityRole="button"
                          accessibilityLabel={`${strings.editor.confirmEstimate} ${displayName}`}
                          style={[styles.confirmChip, { backgroundColor: tokens.olive }]}
                        >
                          <Icon name="check" size={20} color={tokens.onOlive} />
                        </Pressable>
                      ) : null}
                    </View>
                  );
                }
                return (
                  <View
                    key={line.localId}
                    onLayout={(e) => recordRow(line.localId, e.nativeEvent.layout.y)}
                    style={[
                      styles.editCard,
                      isEstimated
                        ? {
                            backgroundColor: tokens.estimatedTint,
                            borderColor: tokens.estimatedBorder,
                            borderStyle: "dashed",
                          }
                        : {
                            backgroundColor: tokens.card,
                            borderColor: lineErr ? tokens.coral : tokens.oliveText,
                          },
                    ]}
                  >
                    <TextInput
                      accessibilityLabel={strings.editor.fields.ingredientPlaceholder}
                      value={line.nameText}
                      returnKeyType="next"
                      submitBehavior="submit"
                      onSubmitEditing={() => quantities.current.get(line.localId)?.focus()}
                      editable={!submitting}
                      autoFocus={editingLineId === line.localId && lineErr === undefined}
                      onChangeText={(nameText) =>
                        dispatch({
                          type: "UPDATE_LINE",
                          groupId: group.localId,
                          lineId: line.localId,
                          patch: { nameText },
                        })
                      }
                      placeholder={strings.editor.fields.ingredientPlaceholder}
                      placeholderTextColor={tokens.textSecondary}
                      style={[
                        styles.fullNameInput,
                        {
                          backgroundColor: tokens.background,
                          color: tokens.text,
                          borderColor: lineErr?.name ? tokens.coral : tokens.hairline,
                        },
                      ]}
                    />
                    {lineErr?.name ? (
                      <AppText variant="caption" tone="coral">
                        {strings.editor.validation[lineErr.name]}
                      </AppText>
                    ) : null}

                    <View style={styles.qtyUnitRow}>
                      <TextInput
                        accessibilityLabel={strings.editor.fields.quantityPlaceholder}
                        value={line.quantityText}
                        ref={(node) => {
                          if (node) quantities.current.set(line.localId, node);
                          else quantities.current.delete(line.localId);
                        }}
                        returnKeyType="done"
                        editable={!submitting}
                        onChangeText={(quantityText) =>
                          dispatch({
                            type: "UPDATE_LINE",
                            groupId: group.localId,
                            lineId: line.localId,
                            patch: { quantityText },
                          })
                        }
                        placeholder={strings.editor.fields.quantityPlaceholder}
                        placeholderTextColor={tokens.textSecondary}
                        style={[
                          styles.qtyInput,
                          {
                            backgroundColor: tokens.background,
                            color: tokens.text,
                            borderColor: lineErr?.quantity ? tokens.coral : tokens.hairline,
                          },
                        ]}
                      />

                      <Pressable
                        disabled={submitting}
                        onPress={() => onOpenUnitPicker("unit", group.localId, line.localId)}
                        accessibilityRole="button"
                        accessibilityLabel={strings.editor.fields.unitPlaceholder}
                        style={[
                          styles.unitButton,
                          {
                            backgroundColor: unitLabelText ? tokens.oliveTint : tokens.background,
                            borderColor: lineErr?.unitRaw ? tokens.coral : tokens.hairline,
                          },
                        ]}
                      >
                        <AppText
                          variant="secondary"
                          tone={unitLabelText ? "olive" : "secondary"}
                          numberOfLines={1}
                          style={unitLabelText ? styles.bold : undefined}
                        >
                          {unitLabelText ?? strings.editor.fields.unitPlaceholder}
                        </AppText>
                      </Pressable>
                    </View>

                    {lineErr?.quantity ? (
                      <AppText variant="caption" tone="coral">
                        {strings.editor.validation[lineErr.quantity]}
                      </AppText>
                    ) : null}
                    {lineErr?.unitRaw ? (
                      <AppText variant="caption" tone="coral">
                        {strings.editor.validation[lineErr.unitRaw]}
                      </AppText>
                    ) : null}

                    {isEstimated ? (
                      <View style={styles.estimatedInlineRow}>
                        <AppText
                          variant="caption"
                          style={[styles.bold, { color: tokens.estimatedText }]}
                        >
                          {strings.editor.estimatedShort}
                        </AppText>
                        <Pressable
                          disabled={submitting}
                          onPress={() => {
                            feedback("selection");
                            dispatch({
                              type: "CONFIRM_LINE_ESTIMATE",
                              groupId: group.localId,
                              lineId: line.localId,
                            });
                          }}
                          accessibilityRole="button"
                          style={[styles.confirmPill, { backgroundColor: tokens.olive }]}
                        >
                          <Icon name="check" size={13} color={tokens.onOlive} />
                          <Text style={[styles.confirmPillText, { color: tokens.onOlive }]}>
                            {strings.editor.confirmEstimate}
                          </Text>
                        </Pressable>
                      </View>
                    ) : null}

                    <Tactile
                      disabled={submitting}
                      accessibilityState={{ expanded }}
                      style={styles.more}
                      onPress={() => setAdvancedId(expanded ? null : line.localId)}
                    >
                      <AppText variant="secondary" tone="olive" style={styles.flex1}>
                        {strings.editor.actions.advanced}
                      </AppText>
                      <Icon
                        name={expanded ? "chevronUp" : "chevronDown"}
                        color={tokens.oliveText}
                        size={18}
                      />
                    </Tactile>
                    {expanded ? (
                      <View style={{ gap: 10 }}>
                        <TextInput
                          accessibilityLabel={strings.editor.fields.notePlaceholder}
                          value={line.note}
                          editable={!submitting}
                          onChangeText={(note) =>
                            dispatch({
                              type: "UPDATE_LINE",
                              groupId: group.localId,
                              lineId: line.localId,
                              patch: { note },
                            })
                          }
                          placeholder={strings.editor.fields.notePlaceholder}
                          placeholderTextColor={tokens.textSecondary}
                          style={[
                            styles.noteInput,
                            {
                              backgroundColor: tokens.background,
                              color: tokens.text,
                              borderColor: lineErr?.note ? tokens.coral : tokens.hairline,
                            },
                          ]}
                        />
                        {lineErr?.note ? (
                          <AppText variant="caption" tone="coral">
                            {strings.editor.validation[lineErr.note]}
                          </AppText>
                        ) : null}

                        <AppText variant="caption" tone="secondary">
                          {strings.editor.fields.packLabel}
                        </AppText>
                        <View style={styles.packRow}>
                          <TextInput
                            accessibilityLabel={strings.editor.fields.packLabel}
                            value={line.packSizeText}
                            editable={!submitting}
                            onChangeText={(packSizeText) =>
                              dispatch({
                                type: "UPDATE_LINE",
                                groupId: group.localId,
                                lineId: line.localId,
                                patch: { packSizeText },
                              })
                            }
                            placeholder={strings.editor.fields.packSizePlaceholder}
                            placeholderTextColor={tokens.textSecondary}
                            keyboardType="decimal-pad"
                            style={[
                              styles.packInput,
                              {
                                backgroundColor: tokens.background,
                                color: tokens.text,
                                borderColor: lineErr?.packSize ? tokens.coral : tokens.hairline,
                              },
                            ]}
                          />
                          <Pressable
                            disabled={submitting}
                            onPress={() => onOpenUnitPicker("pack", group.localId, line.localId)}
                            accessibilityRole="button"
                            style={[
                              styles.unitButton,
                              {
                                backgroundColor: packUnitText
                                  ? tokens.oliveTint
                                  : tokens.background,
                                borderColor: tokens.hairline,
                              },
                            ]}
                          >
                            <AppText
                              variant="caption"
                              tone={packUnitText ? "olive" : "secondary"}
                              numberOfLines={1}
                              style={packUnitText ? styles.bold : undefined}
                            >
                              {packUnitText ?? strings.editor.fields.packUnitPlaceholder}
                            </AppText>
                          </Pressable>
                        </View>
                        {lineErr?.packSize ? (
                          <AppText variant="caption" tone="coral">
                            {strings.editor.validation[lineErr.packSize]}
                          </AppText>
                        ) : null}
                        <View style={styles.packRow}>
                          <Pressable
                            disabled={submitting}
                            onPress={() => onOpenCatalogPicker(group.localId, line.localId)}
                            accessibilityRole="button"
                            style={[
                              styles.catalogBtn,
                              {
                                backgroundColor:
                                  line.ingredientId !== null
                                    ? tokens.mintTint
                                    : line.matchStatus === "ambiguous"
                                      ? tokens.estimatedTint
                                      : tokens.background,
                                borderColor: tokens.hairline,
                              },
                            ]}
                          >
                            <AppText
                              variant="caption"
                              tone={line.ingredientId !== null ? "mint" : "secondary"}
                              numberOfLines={1}
                              style={line.ingredientId !== null ? styles.bold : undefined}
                            >
                              {line.ingredientId !== null
                                ? (line.matchedLabel ?? strings.editor.actions.catalogMatched)
                                : line.matchStatus === "ambiguous"
                                  ? strings.editor.actions.catalogAmbiguous
                                  : strings.editor.actions.catalogLink}
                            </AppText>
                          </Pressable>
                          <FilterChip
                            label={strings.editor.fields.optionalLabel}
                            selected={line.optional}
                            onPress={() => {
                              if (!submitting) {
                                dispatch({
                                  type: "UPDATE_LINE",
                                  groupId: group.localId,
                                  lineId: line.localId,
                                  patch: { optional: !line.optional },
                                });
                              }
                            }}
                          />
                        </View>
                      </View>
                    ) : null}

                    <View style={[styles.editFooterRow, { borderTopColor: tokens.hairline }]}>
                      <View style={styles.iconActionRow}>
                        <Pressable
                          disabled={lineIndex === 0 || submitting}
                          onPress={() =>
                            dispatch({
                              type: "MOVE_LINE",
                              groupId: group.localId,
                              lineId: line.localId,
                              direction: "up",
                            })
                          }
                          accessibilityRole="button"
                          accessibilityLabel={strings.editor.actions.moveIngredientUp(displayName)}
                          style={[
                            styles.iconBtn,
                            {
                              backgroundColor: tokens.background,
                              opacity: lineIndex === 0 ? 0.35 : 1,
                            },
                          ]}
                        >
                          <Icon name="chevronUp" size={16} color={tokens.text} />
                        </Pressable>
                        <Pressable
                          disabled={lineIndex === group.lines.length - 1 || submitting}
                          onPress={() =>
                            dispatch({
                              type: "MOVE_LINE",
                              groupId: group.localId,
                              lineId: line.localId,
                              direction: "down",
                            })
                          }
                          accessibilityRole="button"
                          accessibilityLabel={strings.editor.actions.moveIngredientDown(
                            displayName,
                          )}
                          style={[
                            styles.iconBtn,
                            {
                              backgroundColor: tokens.background,
                              opacity: lineIndex === group.lines.length - 1 ? 0.35 : 1,
                            },
                          ]}
                        >
                          <Icon name="chevronDown" size={16} color={tokens.text} />
                        </Pressable>
                        <Pressable
                          disabled={submitting}
                          onPress={() => {
                            feedback("selection");
                            onSetEditingLineId(null);
                            dispatch({
                              type: "REMOVE_LINE",
                              groupId: group.localId,
                              lineId: line.localId,
                            });
                          }}
                          accessibilityRole="button"
                          accessibilityLabel={strings.editor.actions.removeIngredientNamed(
                            displayName,
                          )}
                          style={[styles.iconBtn, { backgroundColor: tokens.coralTint }]}
                        >
                          <Icon name="trash" size={16} color={tokens.coralText} />
                        </Pressable>
                      </View>

                      <Pressable
                        onPress={() => onSetEditingLineId(null)}
                        accessibilityRole="button"
                        style={[styles.doneEditBtn, { backgroundColor: tokens.oliveTint }]}
                      >
                        <Icon name="check" size={15} color={tokens.oliveText} />
                        <AppText variant="caption" tone="olive" style={styles.bold}>
                          {strings.editor.actions.doneEditing}
                        </AppText>
                      </Pressable>
                    </View>
                  </View>
                );
              })}

              {groups.length > 1 ? (
                <QuickAddRow
                  groupId={group.localId}
                  draft={group.quickAdd ?? ""}
                  unitsList={unitsList}
                  submitting={submitting}
                  dispatch={dispatch}
                />
              ) : null}
            </View>
          );
        })}

        <Pressable
          disabled={submitting}
          onPress={() => dispatch({ type: "ADD_GROUP" })}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.addGroupBtn,
            {
              borderColor: tokens.hairline,
              opacity: submitting ? 0.5 : pressed ? 0.75 : 1,
            },
          ]}
        >
          <Icon name="plus" size={16} color={tokens.textSecondary} />
          <AppText variant="secondary" tone="secondary" style={styles.bold}>
            {strings.editor.actions.addGroup}
          </AppText>
        </Pressable>
      </View>
    );
  },
);

const styles = StyleSheet.create({
  section: { gap: 8 },
  sectionHeaderRow: {
    flexWrap: "wrap",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  pastePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    minHeight: 44,
    borderRadius: radii.capsule,
  },
  groupBox: { gap: 3 },
  groupHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  groupTitleInput: {
    minWidth: 0,
    flex: 1,
    minHeight: 44,
    fontSize: 16,
    fontWeight: "600",
    paddingHorizontal: 6,
    borderWidth: 1,
    borderRadius: 12,
  },
  scanRow: {
    minHeight: 48,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  scanRowMain: {
    flex: 1,
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 8,
  },
  more: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 10 },
  confirmChip: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  editCard: {
    borderRadius: 18,
    padding: 12,
    gap: 10,
    borderWidth: 1.5,
  },
  fullNameInput: {
    minHeight: 48,
    borderRadius: 12,
    paddingHorizontal: 12,
    borderWidth: StyleSheet.hairlineWidth,
    fontSize: 16,
    fontWeight: "600",
  },
  qtyUnitRow: { flexWrap: "wrap", flexDirection: "row", alignItems: "center", gap: 8 },
  qtyInput: {
    minWidth: 0,
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 10,
    borderWidth: StyleSheet.hairlineWidth,
    fontSize: 16,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
  },
  unitButton: {
    minWidth: 110,
    maxWidth: "60%",
    flexGrow: 1,
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  catalogBtn: {
    flexGrow: 1,
    flexBasis: 128,
    maxWidth: "100%",
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  estimatedInlineRow: {
    flexWrap: "wrap",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  confirmPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 14,
    minHeight: 44,
    borderRadius: radii.capsule,
  },
  confirmPillText: { fontSize: 13, fontWeight: "600" },
  noteInput: {
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
    fontSize: 16,
  },
  packRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  packInput: {
    minWidth: 0,
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 10,
    borderWidth: StyleSheet.hairlineWidth,
    fontSize: 16,
  },
  editFooterRow: {
    flexWrap: "wrap",
    gap: 6,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  iconActionRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  doneEditBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 16,
    minHeight: 44,
    borderRadius: radii.capsule,
  },
  quickAddRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  quickAddInput: {
    paddingVertical: 11,
    maxHeight: 100,
    lineHeight: 22,
    minWidth: 0,
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    paddingHorizontal: 12,
    borderWidth: StyleSheet.hairlineWidth,
    fontSize: 17,
  },
  quickAddBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  addGroupBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    minHeight: 44,
    borderRadius: 14,
  },
  flex1: { flex: 1 },
  bold: { fontWeight: "600" },
});
