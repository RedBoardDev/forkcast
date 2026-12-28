const motifs = [
  ["pancakes", /\b(pancakes?|crepes?|blinis?)\b/],
  [
    "fruitTart",
    /\b(tartes?|tatin|pies?|galettes?)\b.*\b(pommes?|peches?|abricots?|fruits?|tatin)\b|\b(apple|peach|apricot) (pie|tart)\b/,
  ],
  ["loaf", /\b(pain|bread|focaccia|baguette|brioche|toast|sandwich|burger)\b/],
  [
    "slice",
    /\b(gateau|cake|tiramisu|cheesecake|brownie|fondant|moelleux|chocolat|dessert|muffins?|cookies?|tartelette)\b/,
  ],
  ["pear", /\b(poires?|pears?)\b/],
  ["lemon", /\b(citrons?|lemons?|limonade|lemonade|agrumes)\b/],
  ["tart", /\b(tartes?|quiche|pizza|galette|pissaladiere)\b/],
  ["pot", /\b(curry|ragout|stew|chili|tajine|blanquette|ratatouille|bourguignon)\b/],
  ["greens", /\b(salades?|salad|bowl|taboule|crudites)\b/],
  [
    "bowl",
    /\b(risotto|soupe|soup|bouillon|veloute|dahl|dal|ramen|puree|porridge|riz|rice|pates|pasta|nouilles|spaghetti|linguine|penne|tagliatelles?|lasagnes?|gnocchis?)\b/,
  ],
  ["greens", /\b(legumes|poelee)\b/],
] as const;

export const coverMotif = (title: string) => {
  const words = title.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  return motifs.find(([, pattern]) => pattern.test(words))?.[0] ?? "pot";
};
