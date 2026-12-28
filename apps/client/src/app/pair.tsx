import type { Meta } from "@forkcast/core/contracts";
import Constants from "expo-constants";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  claimDevice,
  fetchMeta,
  hostOf,
  type PairingTarget,
  pairingErrorMessage,
  resolvePairingTarget,
  toPlatform,
} from "../features/pairing/pairing";
import { createApiClient } from "../lib/api/client";
import { useSession } from "../lib/api/session";
import { readClipboardText } from "../lib/clipboard";
import { strings } from "../lib/strings";
import {
  AppText,
  Button,
  Icon,
  ListGroupBox,
  ListRow,
  Segments,
  TextField,
  useTokens,
} from "../ui";
import { CookbookArt } from "../ui/cover-art";
import { useFieldVisibility } from "../ui/field-visibility";

type Step =
  | { readonly kind: "input" }
  | { readonly kind: "busy" }
  | { readonly kind: "confirm"; readonly target: PairingTarget; readonly meta: Meta };

const first = (value: string | string[] | undefined): string =>
  Array.isArray(value) ? (value[0] ?? "") : (value ?? "");

export default function PairScreen() {
  const params = useLocalSearchParams<{ server?: string; code?: string }>();
  const { state, signIn } = useSession();
  const router = useRouter();
  const tokens = useTokens();
  const origin =
    Platform.OS === "web" && typeof window !== "undefined" ? window.location.origin : "";
  const [manual, setManual] = useState(Boolean(origin || params.server || params.code));
  const [link, setLink] = useState("");
  const [server, setServer] = useState(first(params.server) || origin);
  const [code, setCode] = useState(first(params.code));
  const [step, setStep] = useState<Step>({ kind: "input" });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const s = first(params.server);
    const c = first(params.code);
    if (s || c) setManual(true);
    if (s !== "") setServer(s);
    if (c !== "") setCode(c);
  }, [params.server, params.code]);

  const check = async (value = link) => {
    setError(null);
    const target = resolvePairingTarget(
      manual ? { link: "", server, code } : { link: value, server: "", code: "" },
    );
    if (target === null) {
      setError(manual ? strings.pairing.missingFields : strings.pairing.invalidLink);
      return;
    }
    Keyboard.dismiss();
    setStep({ kind: "busy" });
    try {
      const meta = await fetchMeta(createApiClient({ baseUrl: target.server }));
      setStep({ kind: "confirm", target, meta });
    } catch (cause) {
      setError(pairingErrorMessage(cause));
      setStep({ kind: "input" });
    }
  };

  const confirm = async (target: PairingTarget, meta: Meta) => {
    setError(null);
    Keyboard.dismiss();
    setStep({ kind: "busy" });
    try {
      const session = await claimDevice(createApiClient({ baseUrl: target.server }), meta, {
        code: target.code,
        deviceName: Constants.deviceName ?? "Forkcast",
        platform: toPlatform(Platform.OS),
      });
      await signIn(session);
      router.replace("/");
    } catch (cause) {
      setError(pairingErrorMessage(cause));
      setStep({ kind: "confirm", target, meta });
    }
  };

  const copy = strings.pairing;
  const fields = useFieldVisibility();
  const paste = async () => {
    setStep({ kind: "busy" });
    try {
      const value = (await readClipboardText()).trim();
      setLink(value);
      setStep({ kind: "input" });
      if (value) await check(value);
      else setError(strings.capture.forms.pasteError);
    } catch {
      setStep({ kind: "input" });
      setError(strings.capture.forms.pasteError);
    }
  };
  const paired = state.status === "paired";
  const canPaste = !manual && !link.trim();
  return (
    <SafeAreaView
      edges={paired ? ["left", "right", "bottom"] : ["top", "left", "right", "bottom"]}
      style={[styles.fill, { backgroundColor: tokens.background }]}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.page}
      >
        <ScrollView
          {...fields}
          style={styles.fill}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
          contentContainerStyle={styles.content}
        >
          {!paired ? (
            <View style={styles.hero}>
              <CookbookArt />
              <AppText variant="largeTitle">{copy.welcome}</AppText>
            </View>
          ) : null}
          {paired ? <AppText tone="coral">{copy.replaces}</AppText> : null}
          {step.kind === "confirm" ? (
            <View style={styles.form}>
              <AppText variant="section">{copy.hostFound}</AppText>
              <ListGroupBox>
                <ListRow
                  leading={<Icon name="check" size={24} color={tokens.mintText} />}
                  title={hostOf(step.target.server)}
                  description={step.meta.instanceName}
                />
              </ListGroupBox>
              <Button
                variant="tertiary"
                icon="edit"
                label={copy.edit}
                onPress={() => {
                  setManual(true);
                  setLink("");
                  setServer(step.target.server);
                  setCode(step.target.code);
                  setStep({ kind: "input" });
                  setError(null);
                }}
              />
            </View>
          ) : step.kind === "busy" ? (
            <View style={styles.hero}>
              <ActivityIndicator size="large" color={tokens.oliveText} />
              <AppText tone="secondary">{copy.checking}</AppText>
            </View>
          ) : (
            <View style={styles.form}>
              <AppText tone="secondary" style={styles.intro}>
                {copy.intro}
              </AppText>
              <Segments
                selected={manual ? "code" : "link"}
                options={
                  [
                    { value: "link", label: copy.linkMode },
                    { value: "code", label: copy.codeMode },
                  ] as const
                }
                onSelect={(mode) => {
                  setManual(mode === "code");
                  setError(null);
                }}
              />
              {manual ? (
                <>
                  <TextField
                    label={copy.serverLabel}
                    value={server}
                    onChangeText={setServer}
                    placeholder={copy.serverPlaceholder}
                    autoCapitalize="none"
                    autoCorrect={false}
                    inputMode="url"
                  />
                  <TextField
                    label={copy.codeLabel}
                    value={code}
                    textContentType="oneTimeCode"
                    onChangeText={setCode}
                    placeholder={copy.codePlaceholder}
                    returnKeyType="done"
                    onSubmitEditing={() => void check()}
                    autoCapitalize="characters"
                    autoCorrect={false}
                  />
                </>
              ) : (
                <TextField
                  returnKeyType="go"
                  onSubmitEditing={() => void check()}
                  label={copy.linkLabel}
                  value={link}
                  onChangeText={setLink}
                  placeholder={copy.linkPlaceholder}
                  autoCapitalize="none"
                  autoCorrect={false}
                  inputMode="url"
                />
              )}
            </View>
          )}
          {error ? <AppText tone="coral">{error}</AppText> : null}
        </ScrollView>
        {step.kind !== "busy" ? (
          <View style={styles.dock}>
            {step.kind === "confirm" ? (
              <Button
                icon="check"
                label={copy.confirm}
                onPress={() => void confirm(step.target, step.meta)}
              />
            ) : canPaste ? (
              <Button icon="clipboard" label={copy.paste} onPress={() => void paste()} />
            ) : (
              <Button icon="link" label={copy.check} onPress={() => void check()} />
            )}
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: { flex: 1, width: "100%", alignSelf: "center", maxWidth: 540 },
  content: { flexGrow: 1, justifyContent: "center", padding: 22, gap: 20 },
  form: { gap: 16 },
  hero: { alignItems: "center", gap: 10 },
  intro: { textAlign: "center", paddingHorizontal: 6 },
  dock: { paddingHorizontal: 20, paddingVertical: 12 },
});
