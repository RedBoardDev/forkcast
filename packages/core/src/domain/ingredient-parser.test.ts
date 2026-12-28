import { describe, expect, it } from "vitest";
import type { Unit } from "../contracts/catalog";
import { buildUnitAliasLookup, parseIngredientLine } from "./ingredient-parser";

describe("parseIngredientLine", () => {
  it("parses standalone unicode fractions", () => {
    expect(parseIngredientLine("½ c. à c. de sel")).toMatchObject({
      quantityMin: 0.5,
      quantityMax: null,
      unitId: "tsp_metric",
      unitRaw: null,
      nameText: "sel",
      qtyOrigin: "source",
    });
    expect(parseIngredientLine("⅓ cup milk")).toMatchObject({
      quantityMin: 0.3333,
      unitId: "cup",
      nameText: "milk",
    });
    expect(parseIngredientLine("⅔ cup cream")).toMatchObject({
      quantityMin: 0.6667,
      unitId: "cup",
      nameText: "cream",
    });
    expect(parseIngredientLine("¾ l de bouillon")).toMatchObject({
      quantityMin: 0.75,
      unitId: "l",
      nameText: "bouillon",
    });
  });

  it("parses mixed unicode fractions like 1½ and 2¼ without digit concatenation", () => {
    expect(parseIngredientLine("1½ cups flour")).toMatchObject({
      quantityMin: 1.5,
      quantityMax: null,
      unitId: "cup",
      nameText: "flour",
    });
    expect(parseIngredientLine("2¼ tsp baking powder")).toMatchObject({
      quantityMin: 2.25,
      unitId: "tsp",
      nameText: "baking powder",
    });
  });

  it("parses mixed and simple slash fractions", () => {
    expect(parseIngredientLine("1 1/2 tbsp olive oil")).toMatchObject({
      quantityMin: 1.5,
      quantityMax: null,
      unitId: "tbsp",
      nameText: "olive oil",
    });
    expect(parseIngredientLine("3/4 cup brown sugar")).toMatchObject({
      quantityMin: 0.75,
      unitId: "cup",
      nameText: "brown sugar",
    });
    expect(parseIngredientLine("1/8 tsp cayenne pepper")).toMatchObject({
      quantityMin: 0.125,
      unitId: "tsp",
      nameText: "cayenne pepper",
    });
  });

  it("parses French comma decimals and English dot decimals", () => {
    expect(parseIngredientLine("1,5 kg de pommes de terre")).toMatchObject({
      quantityMin: 1.5,
      unitId: "kg",
      nameText: "pommes de terre",
    });
    expect(parseIngredientLine("1.5 l water")).toMatchObject({
      quantityMin: 1.5,
      unitId: "l",
      nameText: "water",
    });
  });

  it("parses French spoken numbers (un, une, deux, trois, demi)", () => {
    expect(parseIngredientLine("un oignon")).toMatchObject({
      quantityMin: 1,
      unitId: null,
      nameText: "oignon",
    });
    expect(parseIngredientLine("une gousse d'ail")).toMatchObject({
      quantityMin: 1,
      unitId: "clove",
      nameText: "ail",
    });
    expect(parseIngredientLine("deux tomates")).toMatchObject({
      quantityMin: 2,
      unitId: null,
      nameText: "tomates",
    });
    expect(parseIngredientLine("trois œufs")).toMatchObject({
      quantityMin: 3,
      unitId: null,
      nameText: "œufs",
    });
    expect(parseIngredientLine("demi-citron")).toMatchObject({
      quantityMin: 0.5,
      unitId: null,
      nameText: "citron",
    });
  });

  it("parses English spoken numbers (one, two, half)", () => {
    expect(parseIngredientLine("one carrot")).toMatchObject({
      quantityMin: 1,
      unitId: null,
      nameText: "carrot",
    });
    expect(parseIngredientLine("two cloves of garlic")).toMatchObject({
      quantityMin: 2,
      unitId: "clove",
      nameText: "garlic",
    });
    expect(parseIngredientLine("half a lemon")).toMatchObject({
      quantityMin: 0.5,
      unitId: null,
      nameText: "lemon",
    });
  });

  it("parses Finnish spoken numbers (kaksi, puoli, puolitoista)", () => {
    expect(parseIngredientLine("kaksi sipulia", { language: "fi" })).toMatchObject({
      quantityMin: 2,
      unitId: null,
      nameText: "sipulia",
    });
    expect(parseIngredientLine("puoli dl kermaa", { language: "fi" })).toMatchObject({
      quantityMin: 0.5,
      unitId: "dl",
      nameText: "kermaa",
    });
    expect(parseIngredientLine("puolitoista rkl oliiviöljyä", { language: "fi" })).toMatchObject({
      quantityMin: 1.5,
      unitId: "rkl",
      nameText: "oliiviöljyä",
    });
  });

  it("parses hyphen and en-dash numeric ranges", () => {
    expect(parseIngredientLine("2-3 tomates")).toMatchObject({
      quantityMin: 2,
      quantityMax: 3,
      nameText: "tomates",
    });
    expect(parseIngredientLine("2–3 gousses d'ail")).toMatchObject({
      quantityMin: 2,
      quantityMax: 3,
      unitId: "clove",
      nameText: "ail",
    });
    expect(parseIngredientLine("1,5-2 l de bouillon")).toMatchObject({
      quantityMin: 1.5,
      quantityMax: 2,
      unitId: "l",
      nameText: "bouillon",
    });
  });

  it("parses French 'à' / 'ou' and English 'to' ranges", () => {
    expect(parseIngredientLine("2 à 3 carottes")).toMatchObject({
      quantityMin: 2,
      quantityMax: 3,
      nameText: "carottes",
    });
    expect(parseIngredientLine("2 ou 3 courgettes")).toMatchObject({
      quantityMin: 2,
      quantityMax: 3,
      nameText: "courgettes",
    });
    expect(parseIngredientLine("2 to 3 cloves of garlic")).toMatchObject({
      quantityMin: 2,
      quantityMax: 3,
      unitId: "clove",
      nameText: "garlic",
    });
  });

  it("marks approximate prefixes as estimated qtyOrigin", () => {
    expect(parseIngredientLine("environ 200 g de farine")).toMatchObject({
      quantityMin: 200,
      unitId: "g",
      nameText: "farine",
      qtyOrigin: "estimated",
    });
    expect(parseIngredientLine("~150 ml milk")).toMatchObject({
      quantityMin: 150,
      unitId: "ml",
      nameText: "milk",
      qtyOrigin: "estimated",
    });
  });

  it("parses multiplicative French pack syntax (2 × 400 g boîtes de tomates)", () => {
    expect(parseIngredientLine("2 × 400 g boîtes de tomates")).toMatchObject({
      quantityMin: 2,
      quantityMax: null,
      unitId: "can",
      unitRaw: null,
      packSize: 400,
      packUnitId: "g",
      nameText: "tomates",
    });
  });

  it("parses multiplicative English pack syntax (2 x 400g cans of tomatoes)", () => {
    expect(parseIngredientLine("2 x 400g cans of tomatoes")).toMatchObject({
      quantityMin: 2,
      unitId: "can",
      packSize: 400,
      packUnitId: "g",
      nameText: "tomatoes",
    });
  });

  it("parses container-then-size pack syntax (1 boîte de 400 g de pois chiches)", () => {
    expect(parseIngredientLine("1 boîte de 400 g de pois chiches")).toMatchObject({
      quantityMin: 1,
      unitId: "can",
      packSize: 400,
      packUnitId: "g",
      nameText: "pois chiches",
    });
  });

  it("parses parenthetical pack syntax on containers", () => {
    expect(parseIngredientLine("2 boîtes de tomates pelées (400 g)")).toMatchObject({
      quantityMin: 2,
      unitId: "can",
      packSize: 400,
      packUnitId: "g",
      nameText: "tomates pelées",
      note: null,
    });
    expect(parseIngredientLine("1 sachet (11 g) de levure chimique")).toMatchObject({
      quantityMin: 1,
      unitId: "packet",
      packSize: 11,
      packUnitId: "g",
      nameText: "levure chimique",
    });
  });

  it("maps French tablespoons to tbsp_metric (15 ml)", () => {
    for (const raw of [
      "2 c. à s. d'huile d'olive",
      "2 càs d'huile d'olive",
      "2 cs d'huile d'olive",
      "2 cuillères à soupe d'huile d'olive",
    ]) {
      expect(parseIngredientLine(raw), raw).toMatchObject({
        quantityMin: 2,
        unitId: "tbsp_metric",
        unitRaw: null,
        nameText: "huile d'olive",
      });
    }
  });

  it("maps French teaspoons to tsp_metric (5 ml)", () => {
    for (const raw of [
      "1 c. à c. de cumin",
      "1 càc de cumin",
      "1 cc de cumin",
      "1 cuillère à café de cumin",
    ]) {
      expect(parseIngredientLine(raw), raw).toMatchObject({
        quantityMin: 1,
        unitId: "tsp_metric",
        nameText: "cumin",
      });
    }
  });

  it("maps English spoons and imperial units accurately", () => {
    expect(parseIngredientLine("2 tbsp olive oil")).toMatchObject({
      quantityMin: 2,
      unitId: "tbsp",
      nameText: "olive oil",
    });
    expect(parseIngredientLine("1 tsp salt")).toMatchObject({
      quantityMin: 1,
      unitId: "tsp",
      nameText: "salt",
    });
    expect(parseIngredientLine("8 oz cheddar cheese")).toMatchObject({
      quantityMin: 8,
      unitId: "oz",
      nameText: "cheddar cheese",
    });
    expect(parseIngredientLine("1 lb ground beef")).toMatchObject({
      quantityMin: 1,
      unitId: "lb",
      nameText: "ground beef",
    });
  });

  it("recognizes French count and herb units including plurals", () => {
    expect(parseIngredientLine("3 tranches de jambon")).toMatchObject({
      quantityMin: 3,
      unitId: "slice",
      nameText: "jambon",
    });
    expect(parseIngredientLine("1 botte de persil")).toMatchObject({
      quantityMin: 1,
      unitId: "bunch",
      nameText: "persil",
    });
    expect(parseIngredientLine("2 branches de thym")).toMatchObject({
      quantityMin: 2,
      unitId: "sprig",
      nameText: "thym",
    });
    expect(parseIngredientLine("1 pincée de sel")).toMatchObject({
      quantityMin: 1,
      unitId: "pinch",
      nameText: "sel",
    });
    expect(parseIngredientLine("1 sachet de levure")).toMatchObject({
      quantityMin: 1,
      unitId: "packet",
      nameText: "levure",
    });
  });

  it("recognizes Finnish units including partitive inflections and gates mm by language", () => {
    expect(parseIngredientLine("2 kpl kananmunia", { language: "fi" })).toMatchObject({
      quantityMin: 2,
      unitId: "piece",
      nameText: "kananmunia",
    });
    expect(parseIngredientLine("2 kynttä valkosipulia", { language: "fi" })).toMatchObject({
      quantityMin: 2,
      unitId: "clove",
      nameText: "valkosipulia",
    });
    expect(parseIngredientLine("1 tölkki tomaattimurskaa", { language: "fi" })).toMatchObject({
      quantityMin: 1,
      unitId: "can",
      nameText: "tomaattimurskaa",
    });
    expect(parseIngredientLine("1 nippu korianteria", { language: "fi" })).toMatchObject({
      quantityMin: 1,
      unitId: "bunch",
      nameText: "korianteria",
    });
    expect(parseIngredientLine("2 tl paprikajauhetta", { language: "fi" })).toMatchObject({
      quantityMin: 2,
      unitId: "tl",
      nameText: "paprikajauhetta",
    });
    expect(parseIngredientLine("1 mm mustapippuria", { language: "fi" })).toMatchObject({
      quantityMin: 1,
      unitId: "mm",
      nameText: "mustapippuria",
    });
    expect(parseIngredientLine("2 mm de gingembre", { language: "fr" })).toMatchObject({
      quantityMin: 2,
      unitId: null,
    });
  });

  it("preserves unrecognized unit words in unitRaw without dropping them", () => {
    expect(parseIngredientLine("1 verre de lait")).toMatchObject({
      quantityMin: 1,
      unitId: null,
      unitRaw: "verre",
      nameText: "lait",
    });
    expect(parseIngredientLine("2 barquettes de fraises")).toMatchObject({
      quantityMin: 2,
      unitId: null,
      unitRaw: "barquettes",
      nameText: "fraises",
    });
    expect(parseIngredientLine("2 sticks of butter")).toMatchObject({
      quantityMin: 2,
      unitId: null,
      unitRaw: "sticks",
      nameText: "butter",
    });
  });

  it("supports custom DB unit alias lookup tables and attached units like 200g", () => {
    const customUnits: Unit[] = [
      {
        id: "g",
        dimension: "mass",
        toBase: 1,
        system: "metric",
        aliases: [{ lang: "und", text: "g", isDisplay: true, isAbbrev: true }],
      },
    ];
    const lookup = buildUnitAliasLookup(customUnits);
    expect(parseIngredientLine("250g de sucre", { unitLookup: lookup })).toMatchObject({
      quantityMin: 250,
      unitId: "g",
      nameText: "sucre",
    });
  });

  it("strips unit/name boundary connectors while preserving compound ingredient names", () => {
    expect(parseIngredientLine("400 ml de lait de coco")).toMatchObject({
      quantityMin: 400,
      unitId: "ml",
      nameText: "lait de coco",
    });
    expect(parseIngredientLine("2 c. à s. de beurre de cacahuète")).toMatchObject({
      quantityMin: 2,
      unitId: "tbsp_metric",
      nameText: "beurre de cacahuète",
    });
    expect(parseIngredientLine("3 pommes de terre")).toMatchObject({
      quantityMin: 3,
      unitId: null,
      unitRaw: null,
      nameText: "pommes de terre",
    });
  });

  it("extracts comma preparation notes cleanly", () => {
    expect(parseIngredientLine("1 oignon, émincé")).toMatchObject({
      quantityMin: 1,
      nameText: "oignon",
      note: "émincé",
      optional: false,
    });
    expect(parseIngredientLine("- 2 carottes, coupées en rondelles")).toMatchObject({
      quantityMin: 2,
      nameText: "carottes",
      note: "coupées en rondelles",
    });
  });

  it("extracts parenthetical notes and multilingual optional markers", () => {
    expect(parseIngredientLine("2 gousses d'ail (facultatif)")).toMatchObject({
      quantityMin: 2,
      unitId: "clove",
      nameText: "ail",
      note: null,
      optional: true,
    });
    expect(parseIngredientLine("100 g de parmesan (râpé, optionnel)")).toMatchObject({
      quantityMin: 100,
      unitId: "g",
      nameText: "parmesan",
      note: "râpé",
      optional: true,
    });
    expect(parseIngredientLine("1 chili pepper, finely chopped (optional)")).toMatchObject({
      quantityMin: 1,
      nameText: "chili pepper",
      note: "finely chopped",
      optional: true,
    });
    expect(parseIngredientLine("1 tl chiliä (valinnainen)", { language: "fi" })).toMatchObject({
      quantityMin: 1,
      unitId: "tl",
      nameText: "chiliä",
      note: null,
      optional: true,
    });
  });

  it("parses qualitative and unquantified lines as unspecified", () => {
    expect(parseIngredientLine("sel, poivre")).toMatchObject({
      quantityMin: null,
      quantityMax: null,
      qtyOrigin: "unspecified",
      nameText: "sel, poivre",
    });
    expect(parseIngredientLine("sel QS")).toMatchObject({
      quantityMin: null,
      quantityMax: null,
      qtyOrigin: "unspecified",
      nameText: "sel",
    });
    expect(parseIngredientLine("a pinch of salt")).toMatchObject({
      quantityMin: null,
      quantityMax: null,
      unitId: "pinch",
      qtyOrigin: "unspecified",
      nameText: "salt",
    });
    expect(parseIngredientLine("suolaa maun mukaan", { language: "fi" })).toMatchObject({
      quantityMin: null,
      quantityMax: null,
      qtyOrigin: "unspecified",
      nameText: "suolaa",
    });
    expect(parseIngredientLine("un peu d'huile d'olive")).toMatchObject({
      quantityMin: null,
      quantityMax: null,
      qtyOrigin: "unspecified",
      nameText: "huile d'olive",
    });
  });

  it("never parses cut sizes in notes as ingredient quantities", () => {
    expect(parseIngredientLine("1 oignon, coupé en dés de 2 cm")).toMatchObject({
      quantityMin: 1,
      quantityMax: null,
      unitId: null,
      unitRaw: null,
      nameText: "oignon",
      note: "coupé en dés de 2 cm",
    });
  });

  it("never parses oven temperatures as ingredient quantities", () => {
    expect(parseIngredientLine("180 °C")).toMatchObject({
      quantityMin: null,
      quantityMax: null,
      unitId: null,
      qtyOrigin: "unspecified",
    });
    expect(parseIngredientLine("Beurre mou (20 °C)")).toMatchObject({
      quantityMin: null,
      quantityMax: null,
      unitId: null,
      qtyOrigin: "unspecified",
      nameText: "Beurre mou",
      note: "20 °C",
    });
  });

  it("never parses milk or cream fat percentages as ingredient quantities", () => {
    expect(parseIngredientLine("lait 2%")).toMatchObject({
      quantityMin: null,
      quantityMax: null,
      unitId: null,
      qtyOrigin: "unspecified",
      nameText: "lait 2%",
    });
    expect(parseIngredientLine("2% milk")).toMatchObject({
      quantityMin: null,
      quantityMax: null,
      unitId: null,
      qtyOrigin: "unspecified",
      nameText: "2% milk",
    });
    expect(parseIngredientLine("250 ml de lait 2%")).toMatchObject({
      quantityMin: 250,
      quantityMax: null,
      unitId: "ml",
      nameText: "lait 2%",
    });
  });

  it("parses English comma and French space/NBSP thousands separators without truncating to 1", () => {
    expect(parseIngredientLine("1,000 g sugar", { language: "en" })).toMatchObject({
      quantityMin: 1000,
      unitId: "g",
      nameText: "sugar",
    });
    expect(parseIngredientLine("1,500 ml water", { language: "en" })).toMatchObject({
      quantityMin: 1500,
      unitId: "ml",
      nameText: "water",
    });
    expect(parseIngredientLine("1 000 g de farine", { language: "fr" })).toMatchObject({
      quantityMin: 1000,
      unitId: "g",
      nameText: "farine",
    });
    expect(parseIngredientLine("1\u00a0000 g de farine", { language: "fr" })).toMatchObject({
      quantityMin: 1000,
      unitId: "g",
      nameText: "farine",
    });
    // Keeps French decimal comma intact
    expect(parseIngredientLine("1,5 kg de farine", { language: "fr" })).toMatchObject({
      quantityMin: 1.5,
      unitId: "kg",
      nameText: "farine",
    });
    expect(parseIngredientLine("1,250 kg de farine", { language: "fr" })).toMatchObject({
      quantityMin: 1.25,
      unitId: "kg",
      nameText: "farine",
    });
  });

  it("preserves qualitative pinch/dash units when numeric quantity is null in EN and FR", () => {
    expect(parseIngredientLine("a pinch of salt", { language: "en" })).toMatchObject({
      quantityMin: null,
      quantityMax: null,
      unitId: "pinch",
      qtyOrigin: "unspecified",
      nameText: "salt",
    });
    expect(parseIngredientLine("une pincée de sel", { language: "fr" })).toMatchObject({
      quantityMin: null,
      quantityMax: null,
      unitId: "pinch",
      qtyOrigin: "unspecified",
      nameText: "sel",
    });
    // Falls back to unitRaw if custom catalog omits 'pinch'
    const onlyGram = buildUnitAliasLookup([
      {
        id: "g",
        dimension: "mass",
        toBase: 1,
        system: "metric",
        aliases: [{ lang: "und", text: "g", isDisplay: true, isAbbrev: true }],
      },
    ]);
    expect(parseIngredientLine("une pincée de sel", { unitLookup: onlyGram })).toMatchObject({
      quantityMin: null,
      unitId: null,
      unitRaw: "pincée",
      nameText: "sel",
    });
  });
});

describe("ingredient formatting from blogs and dictated recipes", () => {
  it.each([
    ["•1-1/2 cups flour", 1.5, "cup", "flour"],
    ["1⁄2cup cream", 0.5, "cup", "cream"],
    [".5 lb carrots", 0.5, "lb", "carrots"],
    ["1.250,5 g de farine", 1250.5, "g", "farine"],
    ["un demi litre de lait", 0.5, "l", "lait"],
    ["half a cup sugar", 0.5, "cup", "sugar"],
    ["a quarter of a cup sugar", 0.25, "cup", "sugar"],
    ["a quart of water", 1, "quart", "water"],
    ["an ounce of butter", 1, "oz", "butter"],
    ["one and a half cups flour", 1.5, "cup", "flour"],
    ["deux et demi litres de lait", 2.5, "l", "lait"],
    ["3 garlic cloves, minced", 3, "clove", "garlic"],
    ["2 c. à soupe de l’huile d’olive", 2, "tbsp_metric", "huile d’olive"],
    ["2 feuilles de gélatine", 2, "sheet", "gélatine"],
  ] as const)("parses %s", (rawText, quantityMin, unitId, nameText) => {
    expect(parseIngredientLine(rawText)).toMatchObject({
      rawText,
      quantityMin,
      quantityMax: null,
      unitId,
      nameText,
      qtyOrigin: "source",
    });
  });

  it("uses decimal commas for large units only with the appropriate language hint", () => {
    expect(parseIngredientLine("1,000 kg de farine", { language: "fr-FR" }).quantityMin).toBe(1);
    expect(parseIngredientLine("1,000 kg flour", { language: "en-US" }).quantityMin).toBe(1000);
  });

  it("honors repeated range units and standalone abbreviated approximations", () => {
    expect(parseIngredientLine("env. 200 g à 250 g de farine")).toMatchObject({
      nameText: "farine",
      quantityMin: 200,
      quantityMax: 250,
      unitId: "g",
      qtyOrigin: "estimated",
    });
    expect(parseIngredientLine("approx. 1/2-3/4 cup oil")).toMatchObject({
      nameText: "oil",
      quantityMin: 0.5,
      quantityMax: 0.75,
      unitId: "cup",
      qtyOrigin: "estimated",
    });
    expect(parseIngredientLine("½ à 1 c. à c. de sel")).toMatchObject({
      nameText: "sel",
      quantityMin: 0.5,
      quantityMax: 1,
      unitId: "tsp_metric",
    });
  });

  it.each([
    ["2 (14-ounce) cans of tomatoes", 14, "oz", "can", null],
    ["2 14-ounce cans of tomatoes", 14, "oz", "can", null],
    ["2 400 g cans of tomatoes", 400, "g", "can", null],
    ["2 × 400 g tomatoes", 400, "g", null, null],
    ["2 jars (400 g) of tomatoes", 400, "g", null, "jars"],
    ["2 jars of tomatoes (400 g)", 400, "g", null, "jars"],
  ] as const)(
    "preserves the independent count and size in %s",
    (rawText, packSize, packUnitId, unitId, unitRaw) => {
      expect(parseIngredientLine(rawText)).toMatchObject({
        rawText,
        quantityMin: 2,
        nameText: "tomatoes",
        unitId,
        unitRaw,
        packSize,
        packUnitId,
        note: null,
      });
    },
  );

  it("keeps a space-grouped thousands figure without a container", () => {
    expect(parseIngredientLine("2 400 g tomatoes")).toMatchObject({
      quantityMin: 2400,
      unitId: "g",
      nameText: "tomatoes",
      packSize: null,
    });
  });

  it("keeps ingredient names distinct from qualitative units", () => {
    for (const nameText of ["noix", "noisettes", "noix de cajou", "filets de poulet"]) {
      expect(parseIngredientLine(`2 ${nameText}`)).toMatchObject({
        quantityMin: 2,
        nameText,
        unitId: null,
      });
    }
    expect(parseIngredientLine("un filet de saumon")).toMatchObject({
      nameText: "filet de saumon",
      unitId: null,
      quantityMin: 1,
    });
    expect(parseIngredientLine("un filet d’huile d’olive")).toMatchObject({
      nameText: "huile d’olive",
      unitId: "dash",
      quantityMin: null,
    });
    expect(parseIngredientLine("une poignée de noix")).toMatchObject({
      nameText: "noix",
      unitId: "handful",
      quantityMin: null,
    });
    expect(parseIngredientLine("une noix de beurre")).toMatchObject({
      nameText: "beurre",
      unitId: "knob",
      quantityMin: null,
    });
    expect(parseIngredientLine("a pinch of salt to taste (optional)")).toMatchObject({
      nameText: "salt",
      unitId: "pinch",
      quantityMin: null,
      optional: true,
    });
    expect(parseIngredientLine("300 g (de préférence frais) de cassis")).toMatchObject({
      nameText: "cassis",
      note: "de préférence frais",
      unitId: "g",
    });
  });

  it("leaves malformed, out-of-range and non-quantity values unquantified", () => {
    for (const rawText of [
      "0/2 cup sugar",
      "1/0 tsp salt",
      "1 1/0 tsp salt",
      "0.00001 g salt",
      "999999999 kg flour",
      "constructor",
      "half-and-half",
      `${"9".repeat(350)}½ cups flour`,
    ]) {
      expect(parseIngredientLine(rawText), rawText).toMatchObject({
        rawText,
        quantityMin: null,
        quantityMax: null,
        qtyOrigin: "unspecified",
      });
    }
  });
});
