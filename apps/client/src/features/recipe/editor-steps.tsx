import { extractDurationsFromText, formatDurationPill } from "@forkcast/core/domain";
import { type ComponentRef, memo, type RefObject, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { strings } from "../../lib/strings";
import { AppText, Button, GlassIconButton, Icon, radii, useTokens } from "../../ui";
import { feedback } from "../../ui/feedback";
import type { EditorAction, EditorStep, EditorValidationErrors } from "./editor-state";

interface EditorStepsProps {
  readonly steps: readonly EditorStep[];
  readonly errors: EditorValidationErrors | null;
  readonly submitting: boolean;
  readonly recordRow: (id: string, y: number) => void;
  readonly dispatch: (action: EditorAction) => void;
}

const StepRowCard = memo(
  ({
    step,
    recordRow,
    stepIndex,
    totalSteps,
    inputs,
    nextId,
    stepErr,
    submitting,
    dispatch,
  }: {
    readonly step: EditorStep;
    readonly stepIndex: number;
    readonly totalSteps: number;
    readonly inputs: RefObject<Map<string, ComponentRef<typeof TextInput>>>;
    readonly nextId: string | undefined;
    readonly stepErr: EditorValidationErrors["steps"][string] | undefined;
    readonly submitting: boolean;
    readonly recordRow: (id: string, y: number) => void;
    readonly dispatch: (action: EditorAction) => void;
  }) => {
    const tokens = useTokens();
    const detected = useMemo(() => extractDurationsFromText(step.text), [step.text]);
    const [expanded, setExpanded] = useState(false);
    const showDetails = expanded || Boolean(stepErr?.sectionTitle || stepErr?.duration);
    const stepNumber = stepIndex + 1;

    return (
      <View
        onLayout={(e) => recordRow(step.localId, e.nativeEvent.layout.y)}
        style={[styles.stepCard, { borderBottomColor: stepErr ? tokens.coral : tokens.hairline }]}
      >
        <View style={styles.stepTopRow}>
          <View style={[styles.stepNumBadge, { backgroundColor: tokens.oliveTint }]}>
            <Text style={[styles.stepNumText, { color: tokens.oliveText }]}>{stepNumber}</Text>
          </View>
          <View style={{ flex: 1 }}>
            {step.sectionTitle && !showDetails ? (
              <AppText variant="secondary" tone="olive" style={styles.bold}>
                {step.sectionTitle}
              </AppText>
            ) : null}
            <TextInput
              ref={(node) => {
                if (node) inputs.current.set(step.localId, node);
                else inputs.current.delete(step.localId);
              }}
              value={step.text}
              accessibilityLabel={strings.editor.stepText(stepNumber)}
              editable={!submitting}
              autoFocus={stepNumber === totalSteps && !step.text && !stepErr}
              onChangeText={(text) =>
                dispatch({ type: "UPDATE_STEP", stepId: step.localId, patch: { text } })
              }
              placeholder={strings.editor.fields.stepTextPlaceholder}
              placeholderTextColor={tokens.textSecondary}
              multiline
              scrollEnabled={false}
              returnKeyType={showDetails ? "default" : "next"}
              submitBehavior={showDetails ? "newline" : "submit"}
              onSubmitEditing={() => {
                if (submitting) return;
                if (nextId) inputs.current.get(nextId)?.focus();
                else if (step.text.trim()) dispatch({ type: "ADD_STEP" });
              }}
              textAlignVertical="top"
              style={[styles.stepTextInput, { color: tokens.text }]}
            />
          </View>
          <GlassIconButton
            plain
            disabled={submitting}
            label={strings.editor.stepOptions(stepNumber)}
            icon={showDetails ? "chevronUp" : "moreHorizontal"}
            onPress={() => setExpanded(!showDetails)}
          />
        </View>
        {showDetails ? (
          <View style={styles.details}>
            <TextInput
              accessibilityLabel={strings.editor.fields.stepSectionPlaceholder}
              value={step.sectionTitle}
              returnKeyType="done"
              editable={!submitting}
              onChangeText={(sectionTitle) =>
                dispatch({
                  type: "UPDATE_STEP",
                  stepId: step.localId,
                  patch: { sectionTitle },
                })
              }
              placeholder={strings.editor.fields.stepSectionPlaceholder}
              placeholderTextColor={tokens.textSecondary}
              style={[styles.stepSectionInput, { color: tokens.text }]}
            />
            <View style={styles.iconActionRow}>
              <Pressable
                disabled={stepIndex === 0 || submitting}
                onPress={() =>
                  dispatch({
                    type: "MOVE_STEP",
                    stepId: step.localId,
                    direction: "up",
                  })
                }
                accessibilityRole="button"
                accessibilityLabel={strings.editor.actions.moveStepUp(stepNumber)}
                style={[styles.iconBtn, { opacity: stepIndex === 0 ? 0.35 : 1 }]}
              >
                <Icon name="chevronUp" size={19} color={tokens.textSecondary} />
              </Pressable>
              <Pressable
                disabled={stepIndex === totalSteps - 1 || submitting}
                onPress={() =>
                  dispatch({
                    type: "MOVE_STEP",
                    stepId: step.localId,
                    direction: "down",
                  })
                }
                accessibilityRole="button"
                accessibilityLabel={strings.editor.actions.moveStepDown(stepNumber)}
                style={[styles.iconBtn, { opacity: stepIndex === totalSteps - 1 ? 0.35 : 1 }]}
              >
                <Icon name="chevronDown" size={19} color={tokens.textSecondary} />
              </Pressable>
              <Pressable
                disabled={submitting}
                onPress={() => {
                  feedback("selection");
                  dispatch({ type: "REMOVE_STEP", stepId: step.localId });
                }}
                accessibilityRole="button"
                accessibilityLabel={strings.editor.actions.removeStepNamed(stepNumber)}
                style={styles.iconBtn}
              >
                <Icon name="trash" size={19} color={tokens.coralText} />
              </Pressable>
            </View>
          </View>
        ) : null}
        {stepErr?.sectionTitle ? (
          <AppText variant="caption" tone="coral">
            {strings.editor.validation[stepErr.sectionTitle]}
          </AppText>
        ) : null}

        {stepErr?.text ? (
          <AppText variant="caption" tone="coral">
            {strings.editor.validation[stepErr.text]}
          </AppText>
        ) : null}

        {showDetails || step.durationMinText || detected.length ? (
          <View style={styles.stepTimerRow}>
            {showDetails || step.durationMinText ? (
              <View style={styles.stepTimerField}>
                <Icon name="timer" size={15} color={tokens.mintText} />
                <TextInput
                  accessibilityLabel={strings.editor.fields.stepTimerLabel}
                  value={step.durationMinText}
                  editable={!submitting}
                  onChangeText={(durationMinText) =>
                    dispatch({
                      type: "UPDATE_STEP",
                      stepId: step.localId,
                      patch: { durationMinText },
                    })
                  }
                  placeholder={strings.editor.fields.stepTimerLabel}
                  placeholderTextColor={tokens.textSecondary}
                  keyboardType="decimal-pad"
                  style={[
                    styles.timerInput,
                    {
                      backgroundColor: tokens.card,
                      color: tokens.text,
                      borderColor: stepErr?.duration ? tokens.coral : tokens.hairline,
                    },
                  ]}
                />
              </View>
            ) : null}

            {detected.map((dur) => {
              const label = formatDurationPill(dur.seconds);
              return (
                <Pressable
                  key={`${dur.start}-${dur.seconds}`}
                  disabled={submitting}
                  onPress={() => {
                    feedback("selection");
                    dispatch({
                      type: "SET_STEP_DURATION_SEC",
                      stepId: step.localId,
                      seconds: dur.seconds,
                    });
                  }}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.timerSuggestPill,
                    {
                      backgroundColor: tokens.mintTint,
                      opacity: submitting ? 0.5 : pressed ? 0.75 : 1,
                    },
                  ]}
                >
                  <AppText variant="secondary" tone="mint" style={styles.bold}>
                    {strings.editor.actions.applyTimer(label)}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        ) : null}
        {stepErr?.duration ? (
          <AppText variant="caption" tone="coral">
            {strings.editor.validation[stepErr.duration]}
          </AppText>
        ) : null}
      </View>
    );
  },
);

export const EditorStepsSection = memo(
  ({ steps, recordRow, errors, submitting, dispatch }: EditorStepsProps) => {
    const inputs = useRef(new Map<string, ComponentRef<typeof TextInput>>());
    const add = () => {
      if (submitting) return;
      const last = steps.at(-1);
      if (last && !last.text.trim()) {
        inputs.current.get(last.localId)?.focus();
        return;
      }
      dispatch({ type: "ADD_STEP" });
    };
    return (
      <View style={styles.card}>
        {errors?.stepsLimit ? (
          <AppText variant="caption" tone="coral">
            {strings.editor.validation[errors.stepsLimit]}
          </AppText>
        ) : null}

        {steps.map((step, stepIndex) => (
          <StepRowCard
            key={step.localId}
            recordRow={recordRow}
            step={step}
            inputs={inputs}
            nextId={steps[stepIndex + 1]?.localId}
            stepIndex={stepIndex}
            totalSteps={steps.length}
            stepErr={errors?.steps[step.localId]}
            submitting={submitting}
            dispatch={dispatch}
          />
        ))}

        <Button
          variant="tertiary"
          label={strings.editor.actions.addStep}
          icon="plus"
          disabled={submitting}
          onPress={add}
        />
      </View>
    );
  },
);

const styles = StyleSheet.create({
  card: { gap: 6 },
  stepCard: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 8,
    gap: 6,
  },
  stepTopRow: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  details: { flexDirection: "row", alignItems: "center", gap: 8 },
  stepNumBadge: {
    minWidth: 30,
    minHeight: 30,
    marginTop: 7,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 5,
  },
  stepNumText: { fontSize: 16, fontWeight: "700" },
  stepSectionInput: {
    minWidth: 0,
    flex: 1,
    minHeight: 44,
    fontSize: 16,
    fontWeight: "600",
    paddingHorizontal: 4,
  },
  iconActionRow: { flexDirection: "row", alignItems: "center", gap: 2 },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  stepTextInput: {
    minHeight: 48,
    paddingHorizontal: 0,
    paddingVertical: 10,
    fontSize: 18,
    lineHeight: 25,
  },
  stepTimerRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  stepTimerField: { flexDirection: "row", alignItems: "center", gap: 6 },
  timerInput: {
    width: 130,
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 10,
    borderWidth: StyleSheet.hairlineWidth,
    fontSize: 16,
  },
  timerSuggestPill: {
    paddingHorizontal: 14,
    minHeight: 44,
    borderRadius: radii.capsule,
    justifyContent: "center",
  },
  bold: { fontWeight: "600" },
});
