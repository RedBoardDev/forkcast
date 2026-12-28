import { describe, expect, it } from "vitest";
import { scoreEvidenceSufficiency } from "./sufficiency";

describe("scoreEvidenceSufficiency", () => {
  it("recognizes strong recipe text and strips Instagram hashtag/promo noise", () => {
    const caption = `
      Pâtes express au citron !
      Lien en bio pour le PDF. Commente "RECETTE" !
      Ingrédients :
      - 300 g pâtes
      - 2 citrons
      - 50 g parmesan
      - 2 c. à s. huile d'olive
      Cuire les pâtes 10 min puis mélanger avec le jus de citron et le parmesan.
      #pasta #foodporn #fyp #recettefacile
    `;
    const result = scoreEvidenceSufficiency({ texts: [caption] });
    expect(result.level).toBe("strong");
    expect(result.reasonCode).toBeNull();
    expect(result.cleanedText).not.toContain("#foodporn");
    expect(result.cleanedText).not.toContain("Lien en bio");
  });

  it("flags Instagram/social login walls as LOGIN_WALL", () => {
    const result = scoreEvidenceSufficiency({
      texts: ["Log in to Instagram to see photos and videos from friends. Create an account."],
    });
    expect(result.level).toBe("weak");
    expect(result.reasonCode).toBe("LOGIN_WALL");
  });

  it("flags hashtag-only or promo-only captions as INSUFFICIENT_CONTENT", () => {
    const result = scoreEvidenceSufficiency({
      texts: ["OMG so good!! Link in bio! Follow for more! #yummy #foodie #viral"],
    });
    expect(result.level).toBe("weak");
    expect(result.reasonCode).toBe("INSUFFICIENT_CONTENT");
  });

  it("recognizes short spoken voice transcripts with inline quantities and cooking verbs", () => {
    const transcript =
      "Tu prends 200 g de farine et 3 oeufs, tu ajoutes 250 ml de lait, tu mélanges bien au fouet et tu fais cuire dans une poêle chaude.";
    const result = scoreEvidenceSufficiency({ texts: [transcript] });
    expect(result.level).toBe("strong");
    expect(result.reasonCode).toBeNull();
  });

  it("passes short French dictation with word numbers and conjugated verbs, plus compact typed recipes", () => {
    const dictated = scoreEvidenceSufficiency({
      texts: ["Mélangez deux bananes et trois œufs. Faites cuire dix minutes à feu doux."],
      hasTranscript: true,
    });
    expect(dictated.level).not.toBe("weak");
    expect(dictated.reasonCode).toBeNull();

    const compact = scoreEvidenceSufficiency({
      texts: ["100 g farine, 2 œufs. Mélanger et cuire."],
      hasUserText: true,
    });
    expect(compact.level).toBe("strong");
    expect(compact.reasonCode).toBeNull();
  });

  it("strips 'recette complète en bio' promo CTA without falsely triggering hasSectionHeading", () => {
    const promo = scoreEvidenceSufficiency({
      texts: [
        "Incroyable ce plat !! La recette complète est en bio ! Abonne-toi pour plus d'idées #food #viral",
      ],
    });
    expect(promo.signals.hasSectionHeading).toBe(false);
    expect(promo.level).toBe("weak");
    expect(promo.reasonCode).toBe("INSUFFICIENT_CONTENT");
  });
});

describe("compact and noisy captions", () => {
  it("preserves a whole inline recipe next to an Instagram CTA, URL and emoji bullets", () => {
    const scored = scoreEvidenceSufficiency({
      texts: [
        "1,234 likes, 12 comments - chef on June 2: 🍳2 eggs 🥛1½ cups milk 🥣100g flour. Mix and cook! Link in bio https://example.org/cook #food",
      ],
    });
    expect(scored.level).toBe("strong");
    expect(scored.cleanedText).toContain("2 eggs 🥛1½ cups milk 🥣100g flour");
    expect(scored.cleanedText).not.toMatch(/comments|Link in bio|https|#food/);
  });

  it("keeps recipe quantities on a line without sentence breaks before a promo", () => {
    const scored = scoreEvidenceSufficiency({
      texts: ["🥚2 œufs 100 g farine 1 banane mélanger et cuire lien en bio #recette"],
    });
    expect(scored.level).toBe("strong");
    expect(scored.cleanedText).toContain("1 banane mélanger et cuire");
    expect(scored.cleanedText).not.toContain("lien en bio");
  });

  it("recognizes compact spoken recipes and a private French profile", () => {
    expect(scoreEvidenceSufficiency({ texts: ["Mix 2 eggs."], hasTranscript: true }).level).toBe(
      "ambiguous",
    );
    expect(scoreEvidenceSufficiency({ texts: ["Ce compte est privé."] }).reasonCode).toBe(
      "LOGIN_WALL",
    );
    expect(
      scoreEvidenceSufficiency({
        texts: ["Pour 4 personnes, une recette et un délice à partager, retrouvez-moi demain !"],
      }).level,
    ).toBe("weak");
  });
});

it("retains hashtagged ingredients attached to quantities and strips trailing tags", () => {
  const result = scoreEvidenceSufficiency({
    texts: ["100g #farine, 2 #œufs, 50g #beurre. Mélanger puis cuire. #reel #fyp"],
  });
  expect(result.cleanedText).toBe("100g farine, 2 œufs, 50g beurre. Mélanger puis cuire.");
  expect(result.level).toBe("strong");
});
