import type { StorePrice } from "@forkcast/core/contracts";
import { normalizeSearchText } from "@forkcast/core/domain";
import { catalogId } from "../../catalog/exposed";

const references: Readonly<Record<string, string>> = {
  apple_cider_vinegar: "6414505169386",
  avocado: "6438574307029",
  baking_powder: "6414200210017",
  banana: "2005603200008",
  bell_pepper: "2006321600002",
  black_pepper: "6414201002895",
  black_peppercorn: "7340011425731",
  breadcrumbs: "7340191167919",
  brown_sugar: "6414000043051",
  butter: "6438574493821",
  canned_tomatoes: "7340191170414",
  carrot: "6414894501231",
  chicken: "6414891801020",
  chicken_breast: "6414893501508",
  chicken_stock: "7613038671031",
  cinnamon: "7340191158795",
  clove: "6414200136904",
  cocoa_powder: "7340161402200",
  coconut_milk: "7340191176027",
  cornstarch: "7340191169951",
  cooking_cream: "6414893385498",
  cream: "6414893097100",
  cucumber: "2000604700007",
  cumin: "7311311015304",
  dark_chocolate: "7340191149311",
  egg: "6414893096523",
  feta: "5202178003141",
  flour: "6415712000172",
  garlic: "6415350015507",
  garlic_powder: "7340191158863",
  ginger: "2002765600004",
  ground_beef: "6414893500044",
  lactose_free_milk: "6414893097124",
  lemon: "2005023400002",
  lemon_juice: "7340191116641",
  milk: "6415712506032",
  mozzarella: "7340191149779",
  mustard: "7340191162600",
  nutmeg: "7340191189898",
  oats: "6415712000813",
  olive_oil: "7340191185739",
  onion: "6414894500029",
  onion_powder: "7340191189867",
  paprika: "7340191109377",
  parmesan: "7340191157040",
  peanut_butter: "7340191178212",
  penne: "7340191153516",
  potato: "6438574114054",
  powdered_sugar: "7340191173736",
  rapeseed_oil: "6414893048621",
  rice: "7340191185524",
  salt: "5701027004129",
  salted_butter: "6438460913020",
  semi_skimmed_milk: "6414893386488",
  shallot: "6438574113712",
  skim_milk: "6417777000104",
  soy_sauce: "7340191179349",
  spaghetti: "6417700051777",
  sugar: "6414000020021",
  tofu: "7340191186446",
  tomato: "6438574126286",
  tomato_paste: "7340191180895",
  unsalted_butter: "6408430030026",
  vanilla_extract: "5701073067277",
  vanilla_sugar: "6414203406202",
  waxy_potato: "6414894501224",
  white_wine_vinegar: "7340191189089",
  whole_milk: "6415712506117",
  yogurt: "6415712614485",
};

export const suggestedProducts = new Map(
  Object.entries(references).map(([key, id]) => [catalogId("ingredient", key), id]),
);

const words = (s: string): string[] => normalizeSearchText(s).match(/[a-z0-9]+/g) ?? [];

// A flavour on a prepared food (e.g. sea salt on crisps) is not an ingredient offer.
const descriptors = new Set([
  "kotimaista",
  "coop",
  "xtra",
  "rainbow",
  "meira",
  "valio",
  "arla",
  "pirkka",
  "santa",
  "maria",
  "luomu",
  "suomi",
  "suomalainen",
  "kotimainen",
  "tuore",
  "pakaste",
  "maustamaton",
  "noin",
  "n",
  "kpl",
  "kg",
  "g",
  "ml",
  "cl",
  "dl",
  "l",
  "x",
]);
export const matchesName = (name: string, product: StorePrice) => {
  const terms = words(name);
  const title = words(product.name);
  return (
    terms.length > 0 &&
    terms.every((term) => title.includes(term)) &&
    title.every(
      (word) =>
        terms.includes(word) || descriptors.has(word) || /^\d+(?:kg|g|ml|cl|dl|l|kpl)?$/.test(word),
    )
  );
};
