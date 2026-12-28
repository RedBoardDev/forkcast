import { describe, expect, it } from "vitest";
import type { CaptureDraft } from "../contracts/capture";
import { parseIngredientLine } from "../domain";
import { verifyDraftFacts } from "./verifier";

const baseDraft = (overrides: Partial<CaptureDraft> = {}): CaptureDraft => ({
  title: "Quiche",
  language: "fr",
  description: null,
  cuisine: null,
  servings: 4,
  servingsEstimated: false,
  yieldLabel: null,
  times: { prepMin: 15, cookMin: 30, totalMin: 45 },
  timesEstimated: false,
  groups: [
    {
      title: null,
      lines: [
        {
          rawText: "200 g lardons",
          nameText: "lardons",
          note: null,
          quantityMin: 200,
          quantityMax: null,
          unitId: "g",
          unitRaw: null,
          packSize: null,
          packUnitId: null,
          qtyOrigin: "source",
          optional: false,
          ingredientId: null,
          matchStatus: "unmatched",
          matchConfidence: null,
        },
        {
          rawText: "4 œufs",
          nameText: "œufs",
          note: null,
          quantityMin: 4,
          quantityMax: null,
          unitId: null,
          unitRaw: null,
          packSize: null,
          packUnitId: null,
          qtyOrigin: "source",
          optional: false,
          ingredientId: null,
          matchStatus: "unmatched",
          matchConfidence: null,
        },
        {
          rawText: "180 g farine",
          nameText: "farine",
          note: null,
          quantityMin: 180,
          quantityMax: null,
          unitId: "g",
          unitRaw: null,
          packSize: null,
          packUnitId: null,
          qtyOrigin: "source",
          optional: false,
          ingredientId: null,
          matchStatus: "unmatched",
          matchConfidence: null,
        },
      ],
    },
  ],
  steps: [{ sectionTitle: null, text: "Cuire 30 min à 180 °C.", durationSec: 1800 }],
  source: { kind: null, url: null, author: null },
  origin: "captured",
  imageAssetId: null,
  warnings: [],
  duplicateRecipeId: null,
  sourceUrl: null,
  ...overrides,
});

describe("verifyDraftFacts", () => {
  it("never lets temperatures (180 °C) or servings (pour 4) prove ingredient quantities", () => {
    const evidence = [
      "Recette pour 4 personnes. Préchauffer à 180 °C. Utiliser 200 g de lardons, des œufs et de la farine. Cuire 30 min (préparation 15 min).",
    ];
    const verified = verifyDraftFacts(baseDraft(), evidence, { intent: "extract" });
    const lines = verified.groups[0]?.lines ?? [];

    // 200 g lardons IS in evidence -> stays "source"
    expect(lines[0]?.qtyOrigin).toBe("source");
    // 4 œufs is NOT in evidence ("pour 4" is servings role!) -> downgraded to "estimated"
    expect(lines[1]?.qtyOrigin).toBe("estimated");
    // 180 g farine is NOT in evidence ("180 °C" is temperature role!) -> downgraded to "estimated"
    expect(lines[2]?.qtyOrigin).toBe("estimated");

    // Servings (4) and times (15, 30, 45=15+30) ARE corroborated
    expect(verified.servingsEstimated).toBe(false);
    expect(verified.timesEstimated).toBe(false);
    expect(verified.warnings.length).toBeGreaterThan(0);
  });

  it("marks all generated quantities as estimated and enforces ai_generated origin", () => {
    const draft = baseDraft({
      groups: [
        {
          title: null,
          lines: [
            ...(baseDraft().groups[0]?.lines.slice(0, 1) ?? []),
            {
              rawText: "sel",
              nameText: "sel",
              note: null,
              quantityMin: null,
              quantityMax: null,
              unitId: null,
              unitRaw: null,
              packSize: null,
              packUnitId: null,
              qtyOrigin: "source",
              optional: false,
              ingredientId: null,
              matchStatus: "unmatched",
              matchConfidence: null,
            },
          ],
        },
      ],
    });

    const verified = verifyDraftFacts(draft, ["Une quiche rapide"], { intent: "generate" });
    expect(verified.origin).toBe("ai_generated");
    expect(verified.servingsEstimated).toBe(true);
    expect(verified.timesEstimated).toBe(true);
    expect(verified.groups[0]?.lines[0]?.qtyOrigin).toBe("estimated");
    expect(verified.groups[0]?.lines[1]?.qtyOrigin).toBe("unspecified");
  });

  it("uses local contextual matching so '2 œufs' never validates '2000 g beurre' as source", () => {
    const draft = baseDraft({
      groups: [
        {
          title: null,
          lines: [
            {
              rawText: "2 œufs",
              nameText: "œufs",
              note: null,
              quantityMin: 2,
              quantityMax: null,
              unitId: null,
              unitRaw: null,
              packSize: null,
              packUnitId: null,
              qtyOrigin: "source",
              optional: false,
              ingredientId: null,
              matchStatus: "unmatched",
              matchConfidence: null,
            },
            {
              rawText: "2000 g beurre",
              nameText: "beurre",
              note: null,
              quantityMin: 2000,
              quantityMax: null,
              unitId: "g",
              unitRaw: null,
              packSize: null,
              packUnitId: null,
              qtyOrigin: "source",
              optional: false,
              ingredientId: null,
              matchStatus: "unmatched",
              matchConfidence: null,
            },
            {
              rawText: "1000 g farine",
              nameText: "farine",
              note: null,
              quantityMin: 1000,
              quantityMax: null,
              unitId: "g",
              unitRaw: null,
              packSize: null,
              packUnitId: null,
              qtyOrigin: "source",
              optional: false,
              ingredientId: null,
              matchStatus: "unmatched",
              matchConfidence: null,
            },
          ],
        },
      ],
    });

    const verified = verifyDraftFacts(draft, ["Mélanger 2 œufs avec 1 kg de farine."], {
      intent: "extract",
    });
    const lines = verified.groups[0]?.lines ?? [];
    expect(lines[0]?.qtyOrigin).toBe("source");
    expect(lines[1]?.qtyOrigin).toBe("estimated");
    expect(lines[2]?.qtyOrigin).toBe("source");
  });

  it("runs verification on visual inputs for uncertainLineIndexes, normalized uncertainLineTexts, and text conflicts", () => {
    const draft = baseDraft({
      groups: [
        {
          title: null,
          lines: [
            {
              rawText: "200 g farine",
              nameText: "farine",
              note: null,
              quantityMin: 200,
              quantityMax: null,
              unitId: "g",
              unitRaw: null,
              packSize: null,
              packUnitId: null,
              qtyOrigin: "source",
              optional: false,
              ingredientId: null,
              matchStatus: "unmatched",
              matchConfidence: null,
            },
            {
              rawText: "½ c. à c. cannelle",
              nameText: "cannelle",
              note: null,
              quantityMin: 0.5,
              quantityMax: null,
              unitId: "tsp_metric",
              unitRaw: null,
              packSize: null,
              packUnitId: null,
              qtyOrigin: "source",
              optional: false,
              ingredientId: null,
              matchStatus: "unmatched",
              matchConfidence: null,
            },
            {
              rawText: "500 g sucre",
              nameText: "sucre",
              note: null,
              quantityMin: 500,
              quantityMax: null,
              unitId: "g",
              unitRaw: null,
              packSize: null,
              packUnitId: null,
              qtyOrigin: "source",
              optional: false,
              ingredientId: null,
              matchStatus: "unmatched",
              matchConfidence: null,
            },
          ],
        },
      ],
    });

    const verified = verifyDraftFacts(draft, ["Caption: utilisez 100 g de sucre."], {
      intent: "extract",
      hasVisualEvidence: true,
      uncertainLineTexts: ["1/2 c. a c. cannelle"],
    });
    const lines = verified.groups[0]?.lines ?? [];
    expect(lines[0]?.qtyOrigin).toBe("source");
    expect(lines[1]?.qtyOrigin).toBe("estimated");
    // Conflicts with accompanying caption ("100 g de sucre" vs "500 g sucre") -> estimated
    expect(lines[2]?.qtyOrigin).toBe("estimated");
  });
});

const verifyLines = (
  rawLines: string[],
  evidence: string,
  language = "fr",
  hasVisualEvidence = false,
) => {
  const lines = rawLines.map((rawText) => ({
    ...parseIngredientLine(rawText, { language }),
    ingredientId: null,
    matchStatus: "unmatched" as const,
    matchConfidence: null,
  }));
  const verified = verifyDraftFacts(
    baseDraft({ language, groups: [{ title: null, lines }] }),
    [evidence],
    { intent: "extract", hasVisualEvidence },
  );
  return verified.groups.flatMap((group) => group.lines.map((line) => line.qtyOrigin));
};

describe("ingredient evidence", () => {
  it("compares measurements in the same unit before accepting a value", () => {
    expect(
      verifyLines(
        ["1 kg farine", "1000 g farine", "1 g farine", "1001 g farine", "1 l farine", "1 farine"],
        "Verser 1 kg de farine.",
      ),
    ).toEqual(["source", "source", "estimated", "estimated", "estimated", "estimated"]);
    expect(
      verifyLines(["500 ml lait", "50 ml lait", "50 cl lait"], "Chauffer 50 cl de lait."),
    ).toEqual(["source", "estimated", "source"]);
    expect(
      verifyLines(["1 tsp cinnamon", "1 tbsp cinnamon", "1 cup cinnamon"], "1 tsp cinnamon", "en"),
    ).toEqual(["source", "estimated", "estimated"]);
    expect(verifyLines(["1 lb flour", "1 oz flour"], "1 oz flour", "en")).toEqual([
      "estimated",
      "source",
    ]);
  });

  it("keeps adjacent quantities separate, including similar and compound ingredient names", () => {
    expect(
      verifyLines(
        ["100 g sucre", "200 g farine", "200 g sucre", "100 g farine", "2 ail", "2 cailles"],
        "Mélanger 100 g de farine et 200 g de sucre, puis ajouter 2 cailles.",
      ),
    ).toEqual(["estimated", "estimated", "source", "source", "estimated", "source"]);
    expect(
      verifyLines(
        ["2 cups milk", "2 cups almond milk", "2 cups coconut milk", "1 cup flour"],
        "Pour 2 cups of coconut milk into 1 cup flour.",
        "en",
      ),
    ).toEqual(["estimated", "estimated", "source", "source"]);
  });

  it("checks pack counts, measures and both range ends as one phrase", () => {
    expect(
      verifyLines(
        [
          "2 × 400 g boîtes de tomates pelées",
          "2 × 450 g boîtes de tomates pelées",
          "400 g tomates pelées",
          "2 boîtes de tomates pelées",
        ],
        "Ajouter 2 × 400 g boîtes de tomates pelées.",
      ),
    ).toEqual(["source", "estimated", "estimated", "estimated"]);
    expect(
      verifyLines(
        ["1/2 à 1 c. à c. de sel", "½ à 2 c. à c. de sel", "2 c. à c. de sel"],
        "½ à 1 c. à c. de sel, puis 2 c. à c. de sel",
      ),
    ).toEqual(["source", "estimated", "source"]);
  });

  it("supports spoken fractions, tight slash measures, decimal commas and thin spaces", () => {
    expect(
      verifyLines(
        ["1 1/2 c. à s. huile d'olive", "1,25 kg farine", "1/2 l lait", "½ l eau"],
        "Mélanger 1½ c. à s. huile d'olive, 1 250 g de farine, un demi litre de lait et 1/2l d'eau.",
      ),
    ).toEqual(["source", "source", "source", "source"]);
    expect(verifyLines(["½ cup sugar", "2 cups sugar"], "half a cup sugar", "en")).toEqual([
      "source",
      "estimated",
    ]);
  });

  it("does not mistake percentages, step numbers or spoken timings for quantities", () => {
    expect(
      verifyLines(["3 crème", "1 œuf", "2 œufs"], "30% crème. 1. Œuf poché, cuire deux minutes."),
    ).toEqual(["estimated", "estimated", "estimated"]);
    expect(verifyLines(["1 litre lait"], "Ajouter 1 ml lait.", "fr", true)).toEqual(["estimated"]);
  });

  it("keeps leading decimals and handles a quantity following an ingredient label", () => {
    expect(verifyLines(["0.5 cup milk", "5 cups milk"], ".5 cup milk", "en")).toEqual([
      "source",
      "estimated",
    ]);
    expect(verifyLines(["200 g farine", "200 g sucre"], "Farine : 200 g, sucre : 30 g")).toEqual([
      "source",
      "estimated",
    ]);
    expect(verifyLines(["200 g sucre"], "Environ 200 g sucre")).toEqual(["estimated"]);
  });

  it("does not mistake the denominator for a second quantity when a parenthesis was stripped", () => {
    expect(
      verifyLines(
        ["½ cup milk", "2 cups milk", "1 cup cream"],
        "1/2 cup milk (strained) and 1 cup cream",
        "en",
      ),
    ).toEqual(["source", "estimated", "source"]);
  });

  it("uses the corrected count from voice dictation", () => {
    expect(verifyLines(["2 eggs", "3 eggs"], "3 eggs, actually 2 eggs.", "en")).toEqual([
      "source",
      "estimated",
    ]);
    expect(verifyLines(["1 oignon", "2 oignons"], "Deux oignons, pardon un.")).toEqual([
      "source",
      "estimated",
    ]);
    expect(verifyLines(["2 eggs", "3 eggs"], "Add 3 eggs — actually, 2.", "en")).toEqual([
      "source",
      "estimated",
    ]);
  });

  it("only corroborates servings from an explicit serving count", () => {
    for (const text of [
      "4 œufs",
      "Yields 4 cookies.",
      "Pour 4 cups of water.",
      "Pour 4.5 cups of water.",
      "4 minutes",
    ]) {
      expect(verifyDraftFacts(baseDraft(), [text], { intent: "extract" }).servingsEstimated).toBe(
        true,
      );
    }
    for (const text of [
      "Pour quatre personnes",
      "Serves 4",
      "Servings: 4",
      "4–6 portions",
      "Serves four",
    ]) {
      expect(verifyDraftFacts(baseDraft(), [text], { intent: "extract" }).servingsEstimated).toBe(
        false,
      );
    }
  });

  it("keeps late evidence in long transcripts", () => {
    const evidence = "Cuire 15 minutes. Ajouter deux tomates et mélanger. ".repeat(1200);
    expect(
      verifyLines(
        ["500 g farine", "2 tomates", "15 tomates"],
        `${evidence}Incorporer 500 g de farine.`,
      ),
    ).toEqual(["source", "source", "estimated"]);
  });
});
