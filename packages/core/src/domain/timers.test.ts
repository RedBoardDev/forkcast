import { describe, expect, it } from "vitest";
import {
  extractDurationsFromText,
  formatCountdown,
  formatDurationPill,
  matchStepIngredients,
  remainingSeconds,
} from "./timers";

describe("extractDurationsFromText", () => {
  it("parses French and English minutes, hours, seconds and ranges", () => {
    expect(
      extractDurationsFromText("Faire revenir 5 min, puis mijoter 1 h 30 et reposer 10 à 15 min."),
    ).toEqual([
      { label: "5 min", seconds: 300, start: 14, end: 19 },
      { label: "1 h 30", seconds: 5400, start: 34, end: 40 },
      { label: "10 à 15 min", seconds: 900, start: 52, end: 63 },
    ]);
    expect(extractDurationsFromText("Whisk 45 seconds then bake 25 minutes.")).toMatchObject([
      { seconds: 45 },
      { seconds: 1500 },
    ]);
  });

  it("ignores zero durations and text without durations", () => {
    expect(extractDurationsFromText("Mélanger délicatement.")).toEqual([]);
    expect(extractDurationsFromText("Attendre 0 min.")).toEqual([]);
  });
});

describe("countdown and duration formatting", () => {
  it("formats mm:ss and h:mm:ss", () => {
    expect(formatCountdown(0)).toBe("00:00");
    expect(formatCountdown(65)).toBe("01:05");
    expect(formatCountdown(3661)).toBe("1:01:01");
  });

  it("formats pill labels cleanly", () => {
    expect(formatDurationPill(45)).toBe("45 s");
    expect(formatDurationPill(1200)).toBe("20 min");
    expect(formatDurationPill(3600)).toBe("1 h");
    expect(formatDurationPill(5400)).toBe("1 h 30");
  });

  it("computes remaining seconds from absolute endsAt", () => {
    expect(remainingSeconds(10_500, 5_000)).toBe(6);
    expect(remainingSeconds(4_000, 5_000)).toBe(0);
  });
});

describe("matchStepIngredients", () => {
  it("finds ingredients when a step omits a preparation or colour", () => {
    const lines = [
      { key: "a", nameText: "citron jaune" },
      { key: "b", nameText: "parmesan râpé" },
      { key: "c", nameText: "poivre noir" },
      { key: "d", nameText: "chopped onions" },
    ];
    expect(matchStepIngredients("Presse le citron.", lines)).toEqual(["a"]);
    expect(matchStepIngredients("Ajoute le parmesan et le poivre.", lines)).toEqual(["b", "c"]);
    expect(matchStepIngredients("Sauté the onion.", lines)).toEqual(["d"]);
  });

  it("keeps ambiguous colours and unrelated compound ingredients out of a step", () => {
    const lines = [
      { key: "a", nameText: "poivre noir" },
      { key: "b", nameText: "poivre blanc" },
      { key: "c", nameText: "huile d’olive" },
      { key: "d", nameText: "ail haché" },
    ];
    expect(matchStepIngredients("Ajouter l’huile et le poivre.", lines)).toEqual([]);
    expect(matchStepIngredients("Ajouter le poivre blanc.", lines)).toEqual(["b"]);
    expect(matchStepIngredients("Ajouter le persil haché.", lines)).toEqual([]);
  });

  it("matches accented and plural ingredient names inside step text", () => {
    const lines = [
      { key: "l1", nameText: "tomates cerises" },
      { key: "l2", nameText: "huile d'olive" },
      { key: "l3", nameText: "oignon" },
      { key: "l4", nameText: "parmesan" },
    ];
    expect(
      matchStepIngredients(
        "Faire revenir les oignons dans l'huile d'olive puis ajouter la tomate cerise.",
        lines,
      ),
    ).toEqual(["l1", "l2", "l3"]);
  });
});

describe("recipe site duration and ingredient wording", () => {
  it("uses decimal and fractional time values without treating a digit suffix as minutes", () => {
    const values = extractDurationsFromText(
      "Rest 1½ hours, bake 1/2 h, whisk 1.5 minutes, then fry 1,5 à 2,5 min. Wait 1 1/2 minutes.",
    );
    expect(values.map((v) => v.seconds)).toEqual([5400, 1800, 90, 150, 90]);
    expect(extractDurationsFromText("Wait 1/0 h.")).toEqual([]);
  });

  it("does not mistake the next seconds for minutes or duplicate a compound timer", () => {
    const values = extractDurationsFromText("1h30, 2 h 15 min, 1 hour 30 seconds, 12 minutes.");
    expect(values.map((v) => v.seconds)).toEqual([5400, 8100, 3600, 30, 720]);
  });

  it("matches whole words, not oil inside boil, and normalizes ligatures", () => {
    expect(
      matchStepIngredients("Boil water. Ajouter les œufs.", [
        { key: "a", nameText: "oil" },
        { key: "b", nameText: "oeuf" },
      ]),
    ).toEqual(["b"]);
  });
});
