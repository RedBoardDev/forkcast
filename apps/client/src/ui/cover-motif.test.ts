import { coverMotif } from "./cover-motif";

it.each([
  ["Tarte fine aux tomates", "tart"],
  ["Tarte fine aux pommes", "fruitTart"],
  ["Apple pie", "fruitTart"],
  ["Curry de légumes", "pot"],
  ["Soupe aux légumes", "bowl"],
  ["Pancakes", "pancakes"],
  ["GÂTEAU au citron", "slice"],
  ["Poires pochées", "pear"],
  ["Salade d’été", "greens"],
  ["Pain de campagne", "loaf"],
  ["Pâtes au pesto", "bowl"],
  ["La recette de mamie", "pot"],
  ["Painters' lunch", "pot"],
])("selects the illustration for %s", (title, expected) => {
  expect(coverMotif(title)).toBe(expected);
});
