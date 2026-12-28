// JSONB rejects null characters and unpaired surrogates, including a cut in the middle of an emoji.
export const limitText = (text: string, maxChars: number): string => {
  const end =
    maxChars < text.length && /[\uD800-\uDBFF]/.test(text[maxChars - 1] ?? "")
      ? maxChars - 1
      : maxChars;
  return text
    .slice(0, end)
    .replaceAll("\0", "")
    .replace(/[\uD800-\uDFFF]/gu, "�");
};
