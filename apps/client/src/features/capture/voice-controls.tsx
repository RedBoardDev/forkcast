import { useEffect, useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import Animated, { useAnimatedStyle, withTiming } from "react-native-reanimated";
import { strings } from "../../lib/strings";
import { AppText, Tactile, useTokens } from "../../ui";
import { LANGUAGE_OPTIONS, type VoiceLanguageHint } from "./voice-state";

export function LanguagePicker({
  language,
  setLanguage,
  disabled,
}: {
  language: VoiceLanguageHint;
  setLanguage: (value: VoiceLanguageHint) => void;
  disabled: boolean;
}) {
  const t = useTokens();
  return (
    <View
      style={[styles.selector, { backgroundColor: t.card }]}
      accessibilityLabel={strings.editor.fields.languageLabel}
    >
      {LANGUAGE_OPTIONS.map((option) => {
        const selected = option.value === language;
        return (
          <Tactile
            key={option.value}
            disabled={disabled}
            accessibilityState={{ selected }}
            onPress={() => setLanguage(option.value)}
            style={[styles.segment, { backgroundColor: selected ? t.olive : t.card }]}
          >
            <AppText
              variant="secondary"
              style={{ fontWeight: "600", color: selected ? t.onOlive : t.textSecondary }}
            >
              {option.label}
            </AppText>
          </Tactile>
        );
      })}
    </View>
  );
}

const lags = Array.from({ length: 31 }, (_, i) => 30 - i);
function Sample({ value, ink }: { value: number; ink: string }) {
  const animate = useAnimatedStyle(() => ({
    height: withTiming(5 + 0.8 * value, { duration: 155 }),
  }));
  return <Animated.View style={[styles.bar, { backgroundColor: ink }, animate]} />;
}
export function VoiceMeter({
  level,
  elapsed,
  live,
}: {
  level: number;
  elapsed: number;
  live: boolean;
}) {
  const t = useTokens();
  const [samples, setSamples] = useState<readonly { time: number; level: number }[]>([]);
  useEffect(() => {
    if (!live || elapsed <= 0) return;
    setSamples((previous) =>
      previous[0]?.time === elapsed
        ? previous
        : [{ time: elapsed, level }, ...previous.slice(0, lags.length - 1)],
    );
  }, [live, level, elapsed]);
  return (
    <View
      style={styles.meter}
      accessibilityRole="progressbar"
      accessibilityLabel={strings.capture.voice.level}
      accessibilityValue={{ min: 0, max: 100, now: level }}
    >
      {lags.map((lag) => (
        <Sample
          key={lag}
          value={samples[lag]?.level ?? 0}
          ink={samples[lag] ? (live ? t.coralText : t.oliveText) : t.hairline}
        />
      ))}
    </View>
  );
}

export function VoiceNote({
  note,
  setNote,
  disabled,
}: {
  note: string;
  setNote: (value: string) => void;
  disabled: boolean;
}) {
  const t = useTokens();
  return (
    <View style={{ gap: 8 }}>
      <AppText variant="secondary" tone="secondary">
        {strings.capture.voice.noteLabel}
      </AppText>
      <TextInput
        value={note}
        maxLength={10000}
        editable={!disabled}
        onChangeText={setNote}
        placeholder={strings.capture.voice.notePlaceholder}
        placeholderTextColor={t.textSecondary}
        multiline
        textAlignVertical="top"
        style={[styles.note, { backgroundColor: t.card, color: t.text }]}
      />
    </View>
  );
}
const styles = StyleSheet.create({
  selector: {
    padding: 4,
    borderRadius: 18,
    flexDirection: "row",
    alignSelf: "center",
    maxWidth: "100%",
  },
  segment: {
    minWidth: 80,
    flexShrink: 1,
    minHeight: 44,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  bar: { width: 5, borderRadius: 4, flexShrink: 1 },
  meter: {
    height: 90,
    width: "100%",
    flexDirection: "row",
    gap: 4,
    justifyContent: "center",
    alignItems: "center",
  },
  note: { minHeight: 78, borderRadius: 14, padding: 14, fontSize: 17, lineHeight: 24 },
});
