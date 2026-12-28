import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Platform, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { pastedRecipe, preparePaste } from "../../features/capture/paste";
import { useServerInfo } from "../../lib/api/server-info";
import { useApi } from "../../lib/api/session";
import { readClipboardText } from "../../lib/clipboard";
import { strings } from "../../lib/strings";
import { AppText, Button, Icon, ListGroupBox, ListRow, useTokens } from "../../ui";

export default function AddScreen() {
  const t = useTokens();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const source = strings.library.addSources;
  const api = useApi();
  const capabilities = useServerInfo().data?.capabilities;
  const canExtract = capabilities?.recipeAi !== false;
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = useRef(true);
  useFocusEffect(
    useCallback(() => {
      active.current = true;
      return () => {
        active.current = false;
      };
    }, []),
  );
  const paste = async () => {
    if (reading) return;
    setReading(true);
    setError(null);
    try {
      const result = pastedRecipe(await readClipboardText());
      if (!active.current) return;
      if ("error" in result) {
        setError(
          result.error === "tooLarge"
            ? strings.errors.CAPTURE_TOO_LARGE
            : strings.capture.pasteUnavailable,
        );
        return;
      }
      if (!canExtract && result.kind === "text") {
        setError(
          "Collez un lien vers une recette ou saisissez-la à la main. L’analyse du texte est désactivée sur ce serveur.",
        );
        return;
      }
      router.push({
        pathname: "/capture/new",
        params: { kind: result.kind, pasteId: preparePaste(api, result) },
      });
    } catch {
      setError(strings.capture.pasteUnavailable);
    } finally {
      setReading(false);
    }
  };
  const groups = [
    [
      strings.capture.importTitle,
      [
        [
          true,
          source.link,
          "link",
          t.oliveText,
          t.oliveTint,
          () => router.push({ pathname: "/capture/new", params: { kind: "url" } }),
        ],
        [
          canExtract,
          source.photo,
          "image",
          t.mustardText,
          t.mustardTint,
          () => router.push({ pathname: "/capture/media", params: { kind: "image" } }),
        ],
        [
          capabilities?.video !== false,
          source.video,
          "video",
          t.coralText,
          t.coralTint,
          () => router.push({ pathname: "/capture/media", params: { kind: "video" } }),
        ],
        [
          canExtract,
          source.text,
          "fileText",
          t.mintText,
          t.mintTint,
          () => router.push({ pathname: "/capture/new", params: { kind: "text" } }),
        ],
      ],
    ],
    [
      strings.capture.createTitle,
      [
        [
          capabilities?.voice !== false,
          source.voice,
          "mic",
          t.coralText,
          t.coralTint,
          () => router.push("/capture/voice"),
        ],
        [true, source.manual, "edit", t.oliveText, t.oliveTint, () => router.push("/recipe/new")],
        [
          canExtract,
          source.prompt,
          "sparkles",
          t.mustardText,
          t.mustardTint,
          () => router.push({ pathname: "/capture/new", params: { kind: "prompt" } }),
        ],
      ],
    ],
  ] as const;
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: t.background }}
      contentContainerStyle={[
        styles.page,
        {
          paddingTop: Platform.OS === "android" ? insets.top + 12 : 12,
          paddingLeft: insets.left + 18,
          paddingRight: insets.right + 18,
        },
      ]}
    >
      <AppText variant="largeTitle">{strings.tabs.add}</AppText>
      {!canExtract ? (
        <AppText tone="secondary" variant="secondary">
          {strings.capture.noAi}
        </AppText>
      ) : null}
      {groups.map(([label, actions]) => (
        <View key={label} style={styles.group}>
          <AppText variant="section">{label}</AppText>
          <ListGroupBox>
            {actions
              .filter(([enabled]) => enabled)
              .map(([, copy, icon, ink, tint, go], index) => (
                <View key={copy.title}>
                  {index > 0 ? (
                    <View style={[styles.rule, { backgroundColor: t.hairline }]} />
                  ) : null}
                  <ListRow
                    title={copy.title}
                    accessibilityHint={copy.subtitle}
                    leading={
                      <View style={[styles.symbol, { backgroundColor: tint }]}>
                        <Icon name={icon} color={ink} size={22} />
                      </View>
                    }
                    trailing={<Icon name="chevronRight" size={18} color={t.textSecondary} />}
                    onPress={() => {
                      setError(null);
                      go();
                    }}
                  />
                </View>
              ))}
          </ListGroupBox>
        </View>
      ))}
      <View style={styles.paste}>
        {error ? (
          <AppText tone="coral" variant="secondary">
            {error}
          </AppText>
        ) : null}
        <Button
          icon="clipboard"
          label={
            reading
              ? strings.loading
              : canExtract
                ? strings.capture.quickPaste
                : strings.capture.pasteLink
          }
          disabled={reading}
          onPress={() => void paste()}
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: {
    width: "100%",
    maxWidth: 650,
    alignSelf: "center",
    paddingBottom: 22,
    gap: 18,
  },
  group: { gap: 8 },
  rule: { height: StyleSheet.hairlineWidth, marginLeft: 62 },
  symbol: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  paste: { paddingTop: 12, gap: 10 },
});
