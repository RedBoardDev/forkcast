import { type ComponentRef, useRef, useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { strings } from "../../lib/strings";
import { AppText, Button, GlassIconButton, useTokens } from "../../ui";
import type { EditorAction, EditorState, EditorValidationErrors } from "./editor-state";

const fields = strings.editor.fields;
const durations = [
  ["prepMinText", "prepMin", fields.prepLabel],
  ["cookMinText", "cookMin", fields.cookLabel],
  ["totalMinText", "totalMin", fields.totalLabel],
] as const;
type Props = {
  state: EditorState;
  errors: EditorValidationErrors | null;
  disabled: boolean;
  dispatch: (action: EditorAction) => void;
};

export function EditorFacts({ state, errors, disabled, dispatch }: Props) {
  const t = useTokens();
  const [yieldOpen, setYieldOpen] = useState(Boolean(state.yieldLabel));
  const inputs = useRef(new Map<number, ComponentRef<typeof TextInput>>());
  const servings = Number(state.servingsText);
  const known = Number.isSafeInteger(servings) && servings > 0;
  const setPortions = (servingsText: string) =>
    dispatch({ type: "SET_META", patch: { servingsText, servingsEstimated: false } });
  const error = (key: "servings" | "yieldLabel" | (typeof durations)[number][1]) => {
    const issue = errors?.[key];
    return issue ? (
      <AppText variant="caption" tone="coral">
        {strings.editor.validation[issue]}
      </AppText>
    ) : null;
  };
  return (
    <View style={[styles.group, { backgroundColor: t.card }]}>
      <View style={styles.info}>
        <View style={styles.row}>
          <AppText style={styles.name} tone={state.servingsEstimated ? "secondary" : "primary"}>
            {state.servingsEstimated ? fields.servingsEstimatedBadge : fields.servingsLabel}
          </AppText>
          <View
            style={[
              styles.stepper,
              { backgroundColor: t.oliveTint },
              state.servingsEstimated && {
                backgroundColor: t.estimatedTint,
                borderColor: t.estimatedBorder,
                borderStyle: "dashed",
                borderWidth: 1,
              },
            ]}
          >
            <GlassIconButton
              plain
              icon="minus"
              label={strings.recipe.decrease}
              disabled={disabled || !known || servings <= 1}
              color={t.oliveText}
              onPress={() => setPortions(String(servings - 1))}
            />
            <TextInput
              value={state.servingsText}
              keyboardType="number-pad"
              editable={!disabled}
              accessibilityLabel={fields.servingsLabel}
              selectTextOnFocus
              style={[styles.servings, { color: errors?.servings ? t.coralText : t.oliveText }]}
              onChangeText={setPortions}
              placeholder="–"
              placeholderTextColor={t.oliveText}
            />
            <GlassIconButton
              plain
              icon="plus"
              color={t.oliveText}
              label={strings.recipe.increase}
              disabled={disabled}
              onPress={() => setPortions(String(known ? servings + 1 : 1))}
            />
          </View>
        </View>
        {error("servings")}
        {state.servingsEstimated ? (
          <Button
            variant="tertiary"
            disabled={disabled}
            icon="check"
            label={strings.editor.confirmServings}
            onPress={() => {
              if (!disabled) dispatch({ type: "CONFIRM_SERVINGS_ESTIMATE" });
            }}
          />
        ) : null}
        {yieldOpen || state.yieldLabel || errors?.yieldLabel ? (
          <TextInput
            autoFocus={!state.yieldLabel && !errors?.yieldLabel}
            accessibilityLabel={fields.yieldLabel}
            value={state.yieldLabel}
            editable={!disabled}
            onChangeText={(yieldLabel) => dispatch({ type: "SET_META", patch: { yieldLabel } })}
            style={[
              styles.input,
              {
                color: t.text,
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: t.hairline,
              },
            ]}
            placeholder={fields.yieldPlaceholder}
            placeholderTextColor={t.textSecondary}
          />
        ) : null}
        {error("yieldLabel")}
      </View>
      <View style={[styles.times, { borderTopColor: t.hairline }]}>
        {durations.map(([key, issue, label], index) => (
          <View
            key={key}
            style={[
              styles.duration,
              state.timesEstimated && {
                borderColor: t.estimatedBorder,
                borderStyle: "dashed",
                borderWidth: 1,
              },
              {
                backgroundColor: errors?.[issue]
                  ? t.coralTint
                  : state.timesEstimated
                    ? t.estimatedTint
                    : t.card,
              },
            ]}
          >
            <AppText variant="caption" tone="secondary" style={styles.bold}>
              {label}
            </AppText>
            <TextInput
              ref={(node) => {
                if (node) inputs.current.set(index, node);
                else inputs.current.delete(index);
              }}
              value={state[key]}
              editable={!disabled}
              selectTextOnFocus
              keyboardType="number-pad"
              returnKeyType={index < 2 ? "next" : "done"}
              onSubmitEditing={() => inputs.current.get(index + 1)?.focus()}
              accessibilityLabel={label}
              onChangeText={(value) => dispatch({ type: "SET_META", patch: { [key]: value } })}
              placeholder="–"
              placeholderTextColor={t.textSecondary}
              style={[styles.minutes, { color: t.text }]}
            />
          </View>
        ))}
      </View>
      {durations.map(([key, issue]) =>
        errors?.[issue] ? <View key={key}>{error(issue)}</View> : null,
      )}
      {!yieldOpen && !state.yieldLabel && !errors?.yieldLabel ? (
        <Button
          label={fields.addYield}
          variant="tertiary"
          disabled={disabled}
          onPress={() => setYieldOpen(true)}
        />
      ) : null}
      {state.timesEstimated ? (
        <Button
          variant="tertiary"
          disabled={disabled}
          icon="check"
          label={strings.editor.confirmTimes}
          onPress={() => {
            if (!disabled) dispatch({ type: "CONFIRM_TIMES_ESTIMATE" });
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { paddingHorizontal: 14, paddingTop: 10, paddingBottom: 4, gap: 6, borderRadius: 22 },
  info: { gap: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
    flexWrap: "wrap",
  },
  name: { fontWeight: "600", flexShrink: 1 },
  stepper: { flexDirection: "row", alignItems: "center", borderRadius: 24 },
  servings: {
    minHeight: 44,
    width: 54,
    textAlign: "center",
    fontSize: 18,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  times: {
    flexDirection: "row",
    gap: 4,
    flexWrap: "wrap",
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 5,
  },
  duration: {
    flexGrow: 1,
    flexBasis: 88,
    borderRadius: 16,
    paddingTop: 10,
    paddingHorizontal: 5,
    paddingBottom: 2,
  },
  bold: { fontWeight: "600" },
  input: { fontSize: 16, minHeight: 46 },
  minutes: { fontSize: 20, fontWeight: "600", minHeight: 44, fontVariant: ["tabular-nums"] },
});
