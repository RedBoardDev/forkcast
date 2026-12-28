import { parseIngredientLine } from "@forkcast/core/domain";
import { vi } from "vitest";
import type { AiExtractedRecipe } from "../../../../infra/adapters/ai/port";
import type { FetchedPage } from "../../../../infra/adapters/http/port";
import type { AssetRef, Evidence, EvidenceDraft } from "../domain/evidence";
import type { UrlSource } from "../sources/page";
import { type AcquisitionPorts, acquireCapture } from "./acquire";
import type { MatchLines } from "./build-draft";
import { convertCapture } from "./convert";
import type { RecipeModel } from "./providers/recipe";
import { type AttemptState, runAttempt } from "./run-attempt";
import type { LoadImage } from "./visuals";

export const recipe: AiExtractedRecipe = {
  title: "Pancakes",
  language: "en",
  description: null,
  cuisine: null,
  servings: 2,
  servingsEstimated: false,
  yieldLabel: null,
  prepMin: 5,
  cookMin: 10,
  totalMin: null,
  timesEstimated: false,
  author: null,
  warnings: [],
  groups: [{ title: null, lines: ["200 g flour", "2 eggs", "300 ml milk"] }],
  steps: [{ text: "Mix and cook for 10 minutes.", durationSec: null, sectionTitle: null }],
};

export const complete = JSON.stringify({
  "@type": "Recipe",
  name: "Rice",
  recipeIngredient: ["200 g rice"],
  recipeInstructions: "Boil the rice for 15 minutes.",
});

export const asset = (id: string): AssetRef => ({
  id,
  storageKey: id,
  mimeType: "image/jpeg",
  width: null,
  height: null,
  thumbhash: null,
});

export const row = (kind: Evidence["kind"], overrides: Partial<Evidence> = {}): Evidence => ({
  id: kind,
  partKey: kind,
  ordinal: 0,
  kind,
  textContent: null,
  asset: null,
  expiresAt: null,
  meta: null,
  inheritedFromId: null,
  ...overrides,
});

export const speech = (text: string) => ({
  text,
  durationSec: 8,
  language: "en",
  segments: [{ startSec: 0, endSec: 8, text }],
});

export const page: FetchedPage = {
  finalUrl: "https://example.test/recipe",
  statusCode: 200,
  canonicalUrl: null,
  title: null,
  description: null,
  mainText: null,
  author: null,
  jsonLd: [],
};

const unsupported = async (): Promise<never> => {
  throw new Error("Unplanned capture operation");
};

const matchLines: MatchLines = async ({ lines, language }) =>
  lines.map((rawText) => ({
    ...parseIngredientLine(rawText, { language }),
    candidates: [],
    bestMatchId: null,
    matchStatus: "unmatched",
  }));

export const captureFixture = (initial: readonly Evidence[] = []) => {
  const evidence = [...initial];
  const writes: EvidenceDraft[] = [];
  const fetchPage = vi.fn<AcquisitionPorts["page"]["fetchPage"]>().mockResolvedValue(page);
  const model = vi.fn<RecipeModel>().mockResolvedValue(recipe);
  const loadImage = vi.fn<LoadImage>(async (ref) => ({
    data: Buffer.from(ref.id),
    mimeType: ref.mimeType,
  }));
  const ports: AcquisitionPorts = {
    checkCurrent: async () => {},
    page: { fetchPage },
    voice: { transcribeRecording: unsupported },
    image: { normalize: unsupported },
    video: {
      decode: unsupported,
      transcribeTrack: unsupported,
      exists: unsupported,
      setExpiry: unsupported,
    },
    saveFrames: unsupported,
    async saveEvidence(drafts) {
      for (const draft of drafts) {
        writes.push(draft);
        const previous = evidence.findIndex(
          (item) =>
            item.partKey === draft.partKey &&
            item.ordinal === draft.ordinal &&
            item.kind === draft.kind,
        );
        const next = row(draft.kind, {
          ...draft,
          id: `${draft.partKey}:${draft.ordinal}:${draft.kind}`,
        });
        if (previous < 0) evidence.push(next);
        else evidence[previous] = next;
      }
    },
  };
  const state = {
    findDuplicate: vi.fn<AttemptState["findDuplicate"]>().mockResolvedValue(null),
    beginConversion: vi.fn<AttemptState["beginConversion"]>().mockResolvedValue(true),
    needsInput: vi.fn<AttemptState["needsInput"]>().mockResolvedValue(undefined),
    saveDraft: vi.fn<AttemptState["saveDraft"]>().mockResolvedValue(undefined),
    fail: vi.fn<AttemptState["fail"]>().mockResolvedValue(undefined),
  };
  const run = async (
    options: {
      url?: string;
      generate?: boolean;
      replaces?: string;
      allowDuplicate?: boolean;
      isFinalAttempt?: boolean;
      sources?: readonly UrlSource[];
      signal?: AbortSignal;
    } = {},
  ) => {
    const input = {
      sourceUrl: options.url ?? null,
      localeHint: "en",
      supersedesId: options.replaces ?? null,
      isFinalAttempt: options.isFinalAttempt ?? true,
      signal: options.signal,
    };
    return runAttempt(
      { ...input, sourceUrlNorm: input.sourceUrl, allowDuplicate: options.allowDuplicate ?? false },
      state,
      {
        acquire: () => acquireCapture(input, [...evidence], ports, options.sources),
        convert: (acquired) =>
          convertCapture(
            { ...input, intent: options.generate ? "generate" : "extract" },
            evidence.toSorted((a, b) => a.ordinal - b.ordinal),
            acquired,
            { model, matchLines, loadImage },
          ),
      },
    );
  };
  return { run, state, ports, fetchPage, model, loadImage, evidence, writes };
};
