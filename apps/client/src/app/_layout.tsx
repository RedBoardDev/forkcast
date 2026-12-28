import { QueryClientProvider } from "@tanstack/react-query";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import { useLayoutEffect, useMemo, useState } from "react";
import { Uniwind } from "uniwind";
import { CaptureShareHost } from "../features/capture/share-receiver";
import { createQueryClient } from "../lib/api/query-client";
import { SessionProvider, useSession } from "../lib/api/session";
import { usePreferences } from "../lib/preferences";
import { strings } from "../lib/strings";
import { Loading, UiProvider, useTokens } from "../ui";
import { usePreferredScheme } from "../ui/tokens";

const RootNavigator = () => {
  const { state } = useSession();
  const dark = usePreferredScheme() === "dark";
  if (state.status === "loading") return <Loading />;
  const paired = state.status === "paired";
  return (
    <Stack
      screenOptions={{
        statusBarStyle: dark ? "light" : "dark",
        headerShown: false,
        headerBackButtonDisplayMode: "minimal",
      }}
    >
      <Stack.Protected guard={paired}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="recipe/[id]" />
        <Stack.Screen
          name="settings"
          options={{ headerShown: true, title: strings.settings.title }}
        />
        <Stack.Screen name="cook/[id]" options={{ gestureEnabled: false }} />
        <Stack.Screen name="recipe/new" />
        <Stack.Screen name="recipe/[id]/edit" />
        <Stack.Screen name="capture/new" />
        <Stack.Screen name="capture/media" />
        <Stack.Screen name="capture/voice" />
        <Stack.Screen
          name="planning"
          options={{ headerShown: true, title: strings.tabs.planning }}
        />
        <Stack.Screen name="courses" />
        <Stack.Screen
          name="stores"
          options={{ headerShown: true, headerTransparent: true, title: "Mon magasin" }}
        />
        <Stack.Screen name="capture/[id]" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Screen
        name="pair"
        options={{ headerShown: paired, headerLargeTitle: false, title: strings.pairing.title }}
      />
    </Stack>
  );
};

export default function RootLayout() {
  const [queryClient] = useState(createQueryClient);
  const tokens = useTokens();
  const appearance = usePreferences((s) => s.theme);
  useLayoutEffect(() => {
    Uniwind.setTheme(appearance);
  }, [appearance]);
  const base = usePreferredScheme() === "dark" ? DarkTheme : DefaultTheme;
  const theme = useMemo(
    () => ({
      ...base,
      colors: {
        ...base.colors,
        background: tokens.background,
        card: tokens.card,
        border: tokens.hairline,
        text: tokens.text,
        primary: tokens.oliveText,
        notification: tokens.coral,
      },
    }),
    [base, tokens],
  );
  return (
    <UiProvider>
      <ThemeProvider value={theme}>
        <QueryClientProvider client={queryClient}>
          <SessionProvider>
            <CaptureShareHost>
              <RootNavigator />
            </CaptureShareHost>
          </SessionProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </UiProvider>
  );
}
