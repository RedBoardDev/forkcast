import { useRouter } from "expo-router";
import { ScrollView, StyleSheet, View } from "react-native";
import { strings } from "../lib/strings";
import { AppText, Button, Chip, Icon, useTokens } from "../ui";
import { CoverArt } from "../ui/cover-art";

export const ComingSoonScreen = () => {
  const t = useTokens();
  const router = useRouter();
  const copy = strings.comingSoon;
  return (
    <ScrollView
      style={{ backgroundColor: t.background }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
    >
      <View style={[styles.preview, { backgroundColor: t.card }]}>
        <View style={styles.gallery} accessible={false}>
          <View style={[styles.print, styles.left]}>
            <CoverArt motif="loaf" seed={0} />
          </View>
          <View style={[styles.print, styles.right]}>
            <CoverArt motif="bowl" seed={1} />
          </View>
          <View style={[styles.seal, { backgroundColor: t.olive, borderColor: t.card }]}>
            <Icon name="calendar" color={t.onOlive} size={26} />
          </View>
        </View>
        <Chip label={copy.title} tone="accent" />
        <AppText variant="recipeTitle" style={styles.center}>
          {copy.week}
        </AppText>
        <AppText tone="secondary" style={styles.center}>
          {copy.planning}
        </AppText>
        <Button
          label={copy.toCook}
          onPress={() =>
            router.navigate({ pathname: "/(tabs)/(library)", params: { view: "toCook" } })
          }
        />
      </View>
    </ScrollView>
  );
};
const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingVertical: 32,
    width: "100%",
    alignSelf: "center",
    maxWidth: 540,
    justifyContent: "center",
  },
  preview: { borderRadius: 24, alignItems: "center", gap: 18, padding: 24 },
  gallery: {
    height: 180,
    width: 242,
    maxWidth: "100%",
    alignItems: "center",
    justifyContent: "flex-end",
  },
  print: {
    width: "54%",
    aspectRatio: 1,
    position: "absolute",
    top: 10,
    overflow: "hidden",
    borderRadius: 18,
  },
  left: { left: 4, transform: [{ rotate: "-10deg" }] },
  right: { right: 4, transform: [{ rotate: "9deg" }] },
  seal: {
    height: 58,
    width: 58,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 29,
    borderWidth: 4,
  },
  center: { textAlign: "center" },
});
