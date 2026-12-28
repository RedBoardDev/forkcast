import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Tactile } from "./tactile";
import { useTokens } from "./tokens";

interface Option<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly invalid?: boolean;
}

export interface SegmentProps<T extends string> {
  readonly options: readonly Option<T>[];
  readonly selected: T;
  readonly onSelect: (value: T) => void;
}

export function Segments<T extends string>({ options, selected, onSelect }: SegmentProps<T>) {
  const t = useTokens();
  const { width, fontScale } = useWindowDimensions();
  const flexible = width / fontScale < 365;
  return (
    <View style={[styles.track, { backgroundColor: t.subtle }]} accessibilityRole="tablist">
      {options.map(({ value, label, invalid }) => {
        const active = selected === value;
        return (
          <Tactile
            key={value}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => onSelect(value)}
            style={[
              styles.option,
              flexible && styles.flexible,
              active && styles.selected,
              active && { backgroundColor: t.raisedCard },
            ]}
          >
            <Text
              style={[
                styles.title,
                {
                  fontWeight: active ? "700" : "500",
                  color: invalid ? t.coralText : active ? t.oliveText : t.text,
                },
              ]}
            >
              {label}
            </Text>
          </Tactile>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: "row", flexWrap: "wrap", padding: 3, borderRadius: 15, gap: 2 },
  option: {
    minHeight: 44,
    flexGrow: 1,
    flexBasis: 0,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 3,
    paddingVertical: 5,
  },
  flexible: { flexBasis: "auto", maxWidth: "100%" },
  title: { fontSize: 15, letterSpacing: -0.25, textAlign: "center" },
  selected: { boxShadow: "0 1px 3px rgba(0,0,0,0.12)" },
});
