import type { Pantry } from "@forkcast/core/contracts";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { AppText, GlassIconButton, Icon, Tactile, useTokens } from "../../ui";

export function FridgeArt({ width = 91 }: { width?: number }) {
  return (
    <Svg width={width} height={width} viewBox="0 0 120 120" accessible={false}>
      <Circle cx="59" cy="61" r="52" fill="#D6ED96" />
      <Rect x="24" y="12" width="62" height="96" rx="11" fill="#1C4E40" />
      <Rect x="30" y="18" width="50" height="82" rx="6" fill="#E9F7DE" />
      <Path
        d="M83 16 111 8v101l-28-5Z"
        fill="#A4CEBA"
        stroke="#1C4E40"
        strokeWidth="4"
        strokeLinejoin="round"
      />
      <Path d="M86 46l21-3m-21 34h21" stroke="#388568" strokeWidth="4" />
      <Rect x="91" y="28" width="6" height="15" rx="2" fill="#F9D158" />
      <Path d="m101 41-1-18h5l1 18Zm-9 33V59h4v-6h5v6h3v15Z" fill="#FCF6DD" />
      <Path d="M31 45h48M31 73h48" stroke="#96C1AE" strokeWidth="4" />
      <Path d="m38 42 1-13 3-4h7l4 4v13Z" fill="#649DA3" />
      <Path d="M38 31h15v6H38Z" fill="#FFF6DD" />
      <Rect x="59" y="29" width="14" height="13" rx="3" fill="#F4B441" />
      <Path d="M58 29h16" stroke="#BC5A37" strokeWidth="4" strokeLinecap="round" />
      <Circle cx="45" cy="62" r="9" fill="#F1774B" />
      <Path d="m40 52 6 3 6-4" stroke="#448844" strokeWidth="4" strokeLinecap="round" />
      <Path d="M57 69q-6-12 0-17t7 8q5-16 12-10t-5 19Z" fill="#7DA840" />
      <Path d="M36 94V81l31 3 8 10Z" fill="#F8CA49" />
      <Circle cx="44" cy="88" r="3" fill="#D58731" />
      <Circle cx="57" cy="91" r="2" fill="#D58731" />
      <Path
        d="M10 28v16m-8-8h16m84 47v12m-6-6h12"
        stroke="#FFF5C4"
        strokeWidth="4"
        strokeLinecap="round"
      />
    </Svg>
  );
}
const heading = "Dans mon frigo";
export function FridgeBanner({
  canScan,
  pantry,
  onEdit,
  onClear,
}: {
  canScan: boolean;
  pantry: Pantry | null;
  onEdit: () => void;
  onClear: () => void;
}) {
  const t = useTokens();
  const prompt = canScan
    ? "Prenez une photo ou ajoutez vos aliments."
    : "Indiquez les aliments que vous avez sous la main.";
  if (pantry) {
    const n = pantry.items.length;
    const label = `Mon frigo · ${n} aliment${n > 1 ? "s" : ""}${pantry.servings ? ` · ${pantry.servings} pers.` : ""}`;
    return (
      <View style={[styles.active, { backgroundColor: t.mintTint }]}>
        <Tactile onPress={onEdit} style={styles.edit}>
          <Icon name="edit" size={21} color={t.mintText} />
          <View style={styles.fill}>
            <AppText style={styles.bold} variant="secondary" tone="mint">
              {label}
            </AppText>
            <AppText variant="caption" numberOfLines={1}>
              {pantry.items.map((i) => i.name).join(", ")}
            </AppText>
          </View>
        </Tactile>
        <GlassIconButton
          plain
          icon="x"
          color={t.mintText}
          label="Retirer le filtre frigo"
          onPress={onClear}
        />
      </View>
    );
  }
  return (
    <Tactile style={styles.banner} onPress={onEdit} accessibilityLabel={`${heading}. ${prompt}`}>
      <FridgeArt />
      <View style={styles.fill}>
        <AppText variant="section" style={styles.title}>
          {heading}
        </AppText>
        <AppText variant="secondary" style={styles.sub}>
          {prompt}
        </AppText>
      </View>
      <View style={styles.action}>
        <Icon name={canScan ? "camera" : "edit"} size={22} color="#1D4435" />
      </View>
    </Tactile>
  );
}
const styles = StyleSheet.create({
  banner: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 13,
    paddingVertical: 14,
    backgroundColor: "#214D3C",
    borderRadius: 24,
    gap: 12,
  },
  action: {
    backgroundColor: "#D6ED96",
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  active: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 18,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  edit: {
    paddingLeft: 5,
    minHeight: 52,
    flexDirection: "row",
    gap: 10,
    alignItems: "center",
    flex: 1,
  },
  fill: { flex: 1, minWidth: 0, gap: 4 },
  title: { color: "#FFFFFF" },
  sub: { color: "#E5F2D8" },
  bold: { fontWeight: "700" },
});
