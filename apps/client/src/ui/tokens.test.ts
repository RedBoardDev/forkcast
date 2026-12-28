import { tokensForScheme } from "./tokens";

const luminance = (hex: string) => {
  const linear = (offset: number) => {
    const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5);
};

it.each(["light", "dark"] as const)(
  "maintains AA text contrast for %s surfaces, chips and controls",
  (scheme) => {
    const t = tokensForScheme(scheme);
    const pairs = [
      [t.onOlive, t.olive],
      [t.onCoral, t.coral],
      [t.onMint, t.mint],
      [t.oliveText, t.oliveTint],
      [t.coralText, t.coralTint],
      [t.mintText, t.mintTint],
      [t.mustardText, t.mustardTint],
      [t.estimatedText, t.estimatedTint],
      [t.text, t.oliveTint],
      [t.textSecondary, t.oliveTint],
      [t.textSecondary, t.estimatedTint],
      [t.oliveText, t.estimatedTint],
      [t.text, t.mintTint],
      [t.text, t.coralTint],
      [t.text, t.estimatedTint],
      [t.estimatedSign, t.estimatedTint],
      ...[
        t.text,
        t.textSecondary,
        t.oliveText,
        t.mintText,
        t.coralText,
        t.estimatedText,
        t.mustardText,
      ].flatMap((color) =>
        [t.card, t.background, t.raisedCard, t.subtle].map(
          (background) => [color, background] as const,
        ),
      ),
    ] as const;
    for (const [color, background] of pairs) {
      const a = luminance(color),
        b = luminance(background);
      expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toBeGreaterThanOrEqual(4.5);
    }
  },
);
