import { Platform, useColorScheme } from "react-native";

import { usePreferences } from "../lib/preferences";

const fills = {
  olive: "#A5BD30",
  onOlive: "#1D2604",
  mint: "#20745F",
  onMint: "#FFFFFF",
  coral: "#B44029",
  onCoral: "#FFFFFF",
  estimatedBorder: "#B47F2E",
};

const lightTokens = {
  ...fills,
  background: "#F5F5EF",
  card: "#FFFFFF",
  raisedCard: "#FFFFFF",
  glassBg: "rgba(255, 255, 252, 0.94)",
  glassBorder: "rgba(38, 42, 17, 0.10)",
  text: "#1D1F14",
  textSecondary: "#5F6255",
  hairline: "#DCDED2",
  oliveText: "#4F660F",
  oliveTint: "#ECF2D2",
  mintText: "#186852",
  mintTint: "#DFF4ED",
  coralText: "#A53B25",
  coralTint: "#FDE6DF",
  mustardText: "#684810",
  mustardTint: "#FBEFC2",
  estimatedText: "#754E0C",
  estimatedSign: "#754E0C",
  estimatedTint: "#FFF6DC",
  subtle: "#E9EBE2",
};

export type Tokens = typeof lightTokens;

const darkTokens: Tokens = {
  ...fills,
  background: "#0D0E0B",
  card: "#1C1D1A",
  raisedCard: "#30312C",
  glassBg: "rgba(36, 37, 32, 0.94)",
  glassBorder: "rgba(255, 255, 240, 0.16)",
  text: "#F4F3EE",
  textSecondary: "#B3B7A7",
  hairline: "#393C32",
  oliveText: "#B5CC45",
  oliveTint: "#283310",
  mintText: "#65D4B2",
  mintTint: "#12352B",
  coralText: "#FF9278",
  coralTint: "#411E16",
  mustardText: "#F7DC80",
  mustardTint: "#3B3112",
  estimatedText: "#F2C94C",
  estimatedSign: "#E5B23A",
  estimatedTint: "#342A0D",
  subtle: "#282A24",
};

export const radii = {
  card: 24,
  photo: 18,
  tile: 16,
  group: 22,
  capsule: 999,
} as const;

const display = Platform.select({
  ios: "ui-rounded",
  android: "sans-serif",
  default: "ui-rounded, 'Nunito', system-ui, sans-serif",
});
export const type = {
  largeTitle: {
    fontFamily: display,
    fontWeight: "800",
    fontSize: 34,
    lineHeight: 41,
    letterSpacing: -1,
  },
  recipeTitle: {
    fontFamily: display,
    fontWeight: "800",
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.75,
  },
  cookingStep: { fontSize: 28, lineHeight: 38, fontWeight: "500", letterSpacing: -0.4 },
  section: {
    fontFamily: display,
    fontSize: 21,
    lineHeight: 26,
    fontWeight: "700",
    letterSpacing: -0.45,
  },
  body: { fontSize: 17, lineHeight: 23, letterSpacing: -0.23 },
  secondary: { fontSize: 15, lineHeight: 20, letterSpacing: -0.1 },
  caption: { fontSize: 13, lineHeight: 18 },
} as const;

export const tokensForScheme = (scheme: ReturnType<typeof useColorScheme>): Tokens =>
  scheme === "dark" ? darkTokens : lightTokens;
export const usePreferredScheme = () => {
  const scheme = useColorScheme();
  const theme = usePreferences((s) => s.theme);
  return theme === "system" ? scheme : theme;
};
export const useTokens = (): Tokens => tokensForScheme(usePreferredScheme());
