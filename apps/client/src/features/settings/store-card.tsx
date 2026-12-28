import type { ShoppingStore } from "@forkcast/core/contracts";
import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Ellipse, Path, Rect } from "react-native-svg";
import { AppText, Icon, Tactile, useTokens } from "../../ui";

function Storefront() {
  return (
    <Svg width="108" height="96" viewBox="0 0 124 110" accessible={false}>
      <Ellipse cx="62" cy="94" rx="60" ry="7" fill="#16382F" />
      <Circle cx="92" cy="30" r="23" fill="#F5D681" />
      <Path d="M13 67V37l42-22 48 22v53H13Z" fill="#F8E8BF" />
      <Rect x="18" y="26" width="79" height="18" rx="4" fill="#FCF4E0" />
      <Rect x="23" y="53" width="38" height="30" rx="4" fill="#214F41" />
      <Path d="m28 70 11-11m-5 15 14-14" stroke="#92C6B3" strokeWidth="3" strokeLinecap="round" />
      <Rect x="68" y="54" width="25" height="37" rx="3" fill="#316452" />
      <Rect x="73" y="60" width="15" height="16" rx="1" fill="#9FC7AC" />
      <Circle cx="74" cy="82" r="2" fill="#F8D984" />
      <Rect x="8" y="88" width="99" height="6" rx="3" fill="#E8BE81" />
      <Path d="M17 33h82l8 13H9Z" fill="#FFF6E3" />
      {Array.from({ length: 7 }, (_, i) => (
        <Path
          key={String(i * 14)}
          d={`M${17 + i * 11.7} 33h11.72L${23 + i * 14} 46a7 7 0 0 1-14 0Z`}
          fill={i % 2 === 0 ? "#E7734A" : "#FFF5D9"}
        />
      ))}
      <Path d="M17 80Q-2 72 8 63q12 1 11 15c2-13 8-20 15-15q2 15-17 17Z" fill="#A3C64D" />
      <Path d="M7 79h23l-3 15H11Z" fill="#F19D55" />
      <Circle cx="103" cy="73" r="11" fill="#82AE4A" />
      <Circle cx="111" cy="82" r="10" fill="#B5CD57" />
      <Path d="M95 84h24l-3 11H98Z" fill="#E8784E" />
    </Svg>
  );
}

export const priceMode = (store: ShoppingStore | null) =>
  store?.provider === "manual"
    ? "Prix saisis à la main"
    : store
      ? "Prix S-kaupat"
      : "Prix de référence S-kaupat";

export function StoreCard({
  store,
  compact = false,
}: {
  store: ShoppingStore | null;
  compact?: boolean;
}) {
  const router = useRouter();
  const t = useTokens();
  const title = store?.name ?? "Choisir un magasin";
  const go = () => router.push("/stores");
  if (compact)
    return (
      <Tactile onPress={go} style={[styles.compact, { backgroundColor: t.card }]}>
        <Icon name="store" size={23} color={t.oliveText} />
        <View style={styles.fill}>
          <AppText style={styles.bold}>{title}</AppText>
          <AppText variant="caption" tone="secondary">
            {store?.address || priceMode(store)}
          </AppText>
        </View>
        <Icon name="chevronRight" color={t.textSecondary} size={19} />
      </Tactile>
    );
  const action = store ? "Changer" : "Rechercher";
  const label = "Mon magasin";
  return (
    <Tactile onPress={go} style={styles.hero} accessibilityHint="Ouvre la recherche de magasins">
      <View style={[styles.fill, { gap: 6 }]}>
        <AppText style={styles.overline} variant="caption">
          {label}
        </AppText>
        <AppText variant="section" style={styles.white}>
          {title}
        </AppText>
        <AppText style={styles.sub} variant="caption">
          {store?.address ||
            (store ? priceMode(store) : "Retrouvez les prix de votre point de vente.")}
        </AppText>
        <View style={styles.cta}>
          <AppText variant="secondary" style={styles.action}>
            {action}
          </AppText>
          <Icon name="chevronRight" size={15} color="#244332" />
        </View>
      </View>
      <Storefront />
    </Tactile>
  );
}
const styles = StyleSheet.create({
  hero: {
    flexDirection: "row",
    backgroundColor: "#234936",
    paddingLeft: 20,
    paddingVertical: 19,
    paddingRight: 12,
    gap: 6,
    borderRadius: 25,
    alignItems: "center",
    overflow: "hidden",
  },
  white: { color: "#FFFFFF" },
  overline: { color: "#D3E5A1", fontWeight: "700" },
  sub: { color: "#EEF5E5" },
  cta: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 5,
    backgroundColor: "#DAF08F",
    borderRadius: 24,
    paddingHorizontal: 13,
    minHeight: 34,
    marginTop: 5,
  },
  action: { fontWeight: "700", color: "#244332" },
  compact: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 15,
    paddingVertical: 12,
    gap: 12,
    borderRadius: 18,
    minHeight: 58,
  },
  fill: { flex: 1, minWidth: 0, gap: 2 },
  bold: { fontWeight: "600" },
});
