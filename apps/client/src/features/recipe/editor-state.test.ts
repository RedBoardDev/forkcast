import {
  type ParsedIngredientMatch,
  type RecipeView,
  recipePatchSchema,
  recipeWriteSchema,
} from "@forkcast/core/contracts";
import { parseIngredientLine } from "@forkcast/core/domain";
import {
  buildEditorSubmitPayload,
  createInitialEditorState,
  type EditorInitialDraft,
  type EditorState,
  editorReducer,
  formatQuantityForInput,
  parsedMatchToInsertLine,
  parseQuantityInput,
} from "./editor-state";

const hasEstimatedFields = (state: EditorState): boolean =>
  state.servingsEstimated ||
  state.timesEstimated ||
  state.groups.some((g) => g.lines.some((line) => line.qtyOrigin === "estimated"));

const UUID_RECIPE = "0193a000-0000-7000-8000-000000000010";
const UUID_GROUP_1 = "0193a000-0000-7000-8000-000000000021";
const UUID_GROUP_2 = "0193a000-0000-7000-8000-000000000022";
const UUID_LINE_1 = "0193a000-0000-7000-8000-000000000031";
const UUID_LINE_2 = "0193a000-0000-7000-8000-000000000032";
const UUID_STEP_1 = "0193a000-0000-7000-8000-000000000041";
const UUID_STEP_2 = "0193a000-0000-7000-8000-000000000042";
const UUID_ING_FLOUR = "0193a000-0000-7000-8000-000000000051";
const UUID_TAG_1 = "0193a000-0000-7000-8000-000000000061";
const UUID_COL_1 = "0193a000-0000-7000-8000-000000000071";

const sampleRecipe: RecipeView = {
  id: UUID_RECIPE,
  version: 3,
  scope: "personal",
  title: "Cookies aux pépites",
  language: "fr",
  description: "Moelleux au centre",
  cuisine: "Américaine",
  servings: 8,
  servingsEstimated: false,
  yieldLabel: "24 cookies",
  times: { prepMin: 15, cookMin: 12, totalMin: 27 },
  timesEstimated: false,
  groups: [
    {
      key: UUID_GROUP_1,
      title: "Pâte",
      lines: [
        {
          key: UUID_LINE_1,
          rawText: "250 g farine",
          nameText: "farine",
          note: "tamisée",
          quantityMin: 250,
          quantityMax: null,
          unitId: "g",
          unitRaw: null,
          packSize: null,
          packUnitId: null,
          qtyOrigin: "source",
          optional: false,
          ingredientId: UUID_ING_FLOUR,
          matchStatus: "matched",
          matchConfidence: 1,
        },
        {
          key: UUID_LINE_2,
          rawText: "2 × 400 g boîtes tomates pelées",
          nameText: "tomates pelées",
          note: null,
          quantityMin: 2,
          quantityMax: null,
          unitId: "can",
          unitRaw: null,
          packSize: 400,
          packUnitId: "g",
          qtyOrigin: "estimated",
          optional: true,
          ingredientId: null,
          matchStatus: "unmatched",
          matchConfidence: null,
        },
      ],
    },
    {
      key: UUID_GROUP_2,
      title: "Garniture",
      lines: [],
    },
  ],
  steps: [
    {
      key: UUID_STEP_1,
      sectionTitle: "Préparation",
      text: "Mélanger la farine et le beurre.",
      durationSec: 300,
    },
    {
      key: UUID_STEP_2,
      sectionTitle: "Cuisson",
      text: "Cuire 12 min à 180 °C.",
      durationSec: 720,
    },
  ],
  source: { kind: "web", url: "https://example.com/cookies", author: "Léa" },
  origin: "manual",
  imageAssetId: null,
  rating: 5,
  isFavorite: true,
  toCook: false,
  cookCount: 2,
  lastCookedAt: null,
  tags: [{ id: UUID_TAG_1, name: "goûter", kind: "user" }],
  collections: [{ id: UUID_COL_1, name: "Desserts", emoji: "🍪" }],
  createdAt: "2026-01-01T10:00:00.000Z",
  updatedAt: "2026-01-02T10:00:00.000Z",
};

describe("parseQuantityInput", () => {
  it("parses French decimals, unicode fractions, mixed fractions, and ranges", () => {
    expect(parseQuantityInput("")).toEqual({
      ok: true,
      min: null,
      max: null,
      estimatedHint: false,
    });
    expect(parseQuantityInput("1,5")).toEqual({
      ok: true,
      min: 1.5,
      max: null,
      estimatedHint: false,
    });
    expect(parseQuantityInput("½")).toEqual({
      ok: true,
      min: 0.5,
      max: null,
      estimatedHint: false,
    });
    expect(parseQuantityInput("1 1/2")).toEqual({
      ok: true,
      min: 1.5,
      max: null,
      estimatedHint: false,
    });
    expect(parseQuantityInput("2-3")).toEqual({
      ok: true,
      min: 2,
      max: 3,
      estimatedHint: false,
    });
    expect(parseQuantityInput("1,5 – 2")).toEqual({
      ok: true,
      min: 1.5,
      max: 2,
      estimatedHint: false,
    });
    expect(parseQuantityInput("≈ 250")).toEqual({
      ok: true,
      min: 250,
      max: null,
      estimatedHint: true,
    });
  });

  it("rejects inverted ranges and invalid values", () => {
    expect(parseQuantityInput("3-1")).toEqual({ ok: false, error: "invalid_range" });
    expect(parseQuantityInput("abc")).toEqual({ ok: false, error: "invalid_quantity" });
    expect(parseQuantityInput("0")).toEqual({ ok: false, error: "invalid_quantity" });
    expect(parseQuantityInput("1/0")).toEqual({ ok: false, error: "invalid_quantity" });
  });

  it("formats quantities cleanly for French input fields", () => {
    expect(formatQuantityForInput(1.5, null)).toBe("1,5");
    expect(formatQuantityForInput(2, 3)).toBe("2-3");
    expect(formatQuantityForInput(null, null)).toBe("");
  });
});

describe("editor-state create & serialize", () => {
  it("builds a valid RecipeWrite payload on create without server keys", () => {
    let state = createInitialEditorState({ kind: "blank" });
    const groupId = state.groups[0]?.localId ?? "";
    const lineId = state.groups[0]?.lines[0]?.localId ?? "";
    const stepId = state.steps[0]?.localId ?? "";

    state = editorReducer(state, {
      type: "SET_META",
      patch: {
        title: "Crêpes bretonnes",
        language: "fr",
        servingsText: "4",
        yieldLabel: "12 crêpes",
        prepMinText: "10",
        cookMinText: "20",
        totalMinText: "30",
      },
    });
    state = editorReducer(state, {
      type: "UPDATE_LINE",
      groupId,
      lineId,
      patch: {
        quantityText: "1,5",
        unitId: null,
        unitRaw: "verre",
        nameText: "lait",
      },
    });
    state = editorReducer(state, {
      type: "UPDATE_STEP",
      stepId,
      patch: { sectionTitle: "Pâte", text: "Mélanger tous les ingrédients." },
    });
    state = editorReducer(state, { type: "SET_STEP_DURATION_SEC", stepId, seconds: 1200 });
    state = editorReducer(state, { type: "TOGGLE_TAG", tagId: UUID_TAG_1 });
    state = editorReducer(state, { type: "TOGGLE_COLLECTION", collectionId: UUID_COL_1 });

    const result = buildEditorSubmitPayload(state);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.payload.patch).toBeNull();
    expect(result.payload.tagIds).toEqual([UUID_TAG_1]);
    expect(result.payload.collectionIds).toEqual([UUID_COL_1]);

    // Validate directly against @forkcast/core Zod schema
    const parsed = recipeWriteSchema.parse(result.payload.write);
    expect(parsed.title).toBe("Crêpes bretonnes");
    expect(parsed.yieldLabel).toBe("12 crêpes");
    expect(parsed.groups[0]?.key).toBeUndefined();
    expect(parsed.groups[0]?.lines[0]).toMatchObject({
      quantityMin: 1.5,
      quantityMax: null,
      unitId: null,
      unitRaw: "verre",
      nameText: "lait",
      qtyOrigin: "source",
    });
    expect(parsed.steps[0]).toMatchObject({
      sectionTitle: "Pâte",
      text: "Mélanger tous les ingrédients.",
      durationSec: 1200,
    });
  });

  it("preserves every server logical key and version across edits and reorders", () => {
    let state = createInitialEditorState({ kind: "recipe", recipe: sampleRecipe });
    expect(hasEstimatedFields(state)).toBe(true);

    // Reorder lines in group 1 and steps
    state = editorReducer(state, {
      type: "MOVE_LINE",
      groupId: UUID_GROUP_1,
      lineId: UUID_LINE_2,
      direction: "up",
    });
    state = editorReducer(state, {
      type: "MOVE_STEP",
      stepId: UUID_STEP_2,
      direction: "up",
    });
    state = editorReducer(state, {
      type: "MOVE_GROUP",
      groupId: UUID_GROUP_2,
      direction: "up",
    });

    // Confirm estimated line
    state = editorReducer(state, {
      type: "CONFIRM_LINE_ESTIMATE",
      groupId: UUID_GROUP_1,
      lineId: UUID_LINE_2,
    });
    expect(hasEstimatedFields(state)).toBe(false);

    const result = buildEditorSubmitPayload(state);
    expect(result.ok).toBe(true);
    if (!result.ok || result.payload.patch === null) return;

    const parsed = recipePatchSchema.parse(result.payload.patch);
    expect(parsed.version).toBe(3);
    expect(parsed.groups.map((g) => g.key)).toEqual([UUID_GROUP_2, UUID_GROUP_1]);
    expect(parsed.groups[1]?.lines.map((l) => l.key)).toEqual([UUID_LINE_2, UUID_LINE_1]);
    expect(parsed.groups[1]?.lines[0]).toMatchObject({
      packSize: 400,
      packUnitId: "g",
      qtyOrigin: "source",
    });
    expect(parsed.steps.map((s) => s.key)).toEqual([UUID_STEP_2, UUID_STEP_1]);
  });

  it("replaces initial blank line on paste-list insertion and supports server match items", () => {
    let state = createInitialEditorState({ kind: "blank" });
    const groupId = state.groups[0]?.localId ?? "";

    const matched: ParsedIngredientMatch = {
      rawText: "2 × 400 g boîtes tomates pelées",
      nameText: "tomates pelées",
      note: null,
      quantityMin: 2,
      quantityMax: null,
      unitId: "can",
      unitRaw: null,
      packSize: 400,
      packUnitId: "g",
      qtyOrigin: "source",
      optional: false,
      candidates: [
        {
          id: UUID_ING_FLOUR,
          key: "canned_tomatoes",
          label: "Tomates pelées",
          categoryKey: "pantry",
          score: 0.98,
          exact: true,
        },
      ],
      bestMatchId: UUID_ING_FLOUR,
      matchStatus: "matched",
    };

    const offlineParsed = parseIngredientLine("1 verre de lait (facultatif)", { language: "fr" });

    state = editorReducer(state, {
      type: "INSERT_PARSED_LINES",
      groupId,
      lines: [parsedMatchToInsertLine(matched), parsedMatchToInsertLine(offlineParsed)],
    });

    expect(state.groups[0]?.lines).toHaveLength(2);
    expect(state.groups[0]?.lines[0]).toMatchObject({
      quantityText: "2",
      packSizeText: "400",
      packUnitId: "g",
      unitId: "can",
      ingredientId: UUID_ING_FLOUR,
      matchedLabel: "Tomates pelées",
    });
    expect(state.groups[0]?.lines[1]).toMatchObject({
      quantityText: "1",
      unitId: null,
      unitRaw: "verre",
      nameText: "lait",
      optional: true,
    });
  });

  it("supports undo after deleting a line, step, or group", () => {
    let state = createInitialEditorState({ kind: "recipe", recipe: sampleRecipe });
    state = editorReducer(state, {
      type: "REMOVE_LINE",
      groupId: UUID_GROUP_1,
      lineId: UUID_LINE_1,
    });
    expect(state.groups[0]?.lines).toHaveLength(1);
    expect(state.undoStack).toHaveLength(1);

    state = editorReducer(state, { type: "UNDO" });
    expect(state.groups[0]?.lines).toHaveLength(2);
    expect(state.groups[0]?.lines[0]?.serverKey).toBe(UUID_LINE_1);
  });

  it("initializes from a capture draft and confirms all estimated fields", () => {
    const draft: EditorInitialDraft = {
      title: "Tarte aux pommes",
      servings: 6,
      servingsEstimated: true,
      times: { prepMin: 20, cookMin: 35, totalMin: 55 },
      timesEstimated: true,
      groups: [
        {
          title: null,
          lines: [
            {
              rawText: "≈ 3 pommes",
              nameText: "pommes",
              quantityMin: 3,
              qtyOrigin: "estimated",
            },
          ],
        },
      ],
      steps: [{ text: "Éplucher et enfourner 35 min." }],
      source: { kind: "social", url: "https://instagram.com/p/abc", author: "@chef" },
    };

    let state = createInitialEditorState({ kind: "draft", draft });
    expect(state.origin).toBe("captured");
    expect(hasEstimatedFields(state)).toBe(true);

    state = editorReducer(state, { type: "CONFIRM_ALL_ESTIMATES" });
    expect(hasEstimatedFields(state)).toBe(false);

    const result = buildEditorSubmitPayload(state);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const parsed = recipeWriteSchema.parse(result.payload.write);
    expect(parsed.origin).toBe("captured");
    expect(parsed.servingsEstimated).toBe(false);
    expect(parsed.timesEstimated).toBe(false);
    expect(parsed.groups[0]?.lines[0]?.qtyOrigin).toBe("source");
  });

  it("reports structured validation errors for invalid inputs", () => {
    let state = createInitialEditorState({ kind: "blank" });
    const groupId = state.groups[0]?.localId ?? "";
    const lineId = state.groups[0]?.lines[0]?.localId ?? "";
    const stepId = state.steps[0]?.localId ?? "";

    state = editorReducer(state, {
      type: "SET_META",
      patch: {
        title: "   ",
        servingsText: "0",
        prepMinText: "-5",
        sourceUrl: "not-a-url",
      },
    });
    state = editorReducer(state, {
      type: "UPDATE_LINE",
      groupId,
      lineId,
      patch: {
        quantityText: "5-2",
        nameText: "",
        packSizeText: "",
        packUnitId: "g",
      },
    });
    state = editorReducer(state, {
      type: "UPDATE_STEP",
      stepId,
      patch: {
        sectionTitle: "Cuisson",
        text: "",
        durationMinText: "abc",
      },
    });

    const result = buildEditorSubmitPayload(state);
    expect(result.ok).toBe(false);
    if (result.ok) return;

    expect(result.errors.title).toBe("titleRequired");
    expect(result.errors.servings).toBe("invalidServings");
    expect(result.errors.prepMin).toBe("invalidMinutes");
    expect(result.errors.sourceUrl).toBe("invalidSourceUrl");
    expect(result.errors.lines[lineId]).toEqual({
      name: "missingIngredientName",
      quantity: "invalidRange",
      packSize: "packUnitNeedsSize",
    });
    expect(result.errors.steps[stepId]).toEqual({
      text: "missingStepText",
      duration: "invalidStepDuration",
    });
  });

  it("updates and clears imageAssetId via SET_META and serializes into write and patch", () => {
    const coverAssetId = "0193a000-0000-7000-8000-000000000999";
    let state = createInitialEditorState({ kind: "recipe", recipe: sampleRecipe });
    expect(state.imageAssetId).toBeNull();
    expect(state.dirty).toBe(false);

    state = editorReducer(state, { type: "SET_META", patch: { imageAssetId: coverAssetId } });
    expect(state.imageAssetId).toBe(coverAssetId);
    expect(state.dirty).toBe(true);

    const withCover = buildEditorSubmitPayload(state);
    expect(withCover.ok).toBe(true);
    if (!withCover.ok || withCover.payload.patch === null) return;
    expect(recipeWriteSchema.parse(withCover.payload.write).imageAssetId).toBe(coverAssetId);
    expect(recipePatchSchema.parse(withCover.payload.patch).imageAssetId).toBe(coverAssetId);

    state = editorReducer(state, { type: "SET_META", patch: { imageAssetId: null } });
    expect(state.imageAssetId).toBeNull();
    const cleared = buildEditorSubmitPayload(state);
    expect(cleared.ok).toBe(true);
    if (!cleared.ok || cleared.payload.patch === null) return;
    expect(recipePatchSchema.parse(cleared.payload.patch).imageAssetId).toBeNull();
  });
});

describe("editor-state adversarial flows", () => {
  it("parses a messy French Instagram ingredient block and preserves existing server keys on append", () => {
    const instagramBlock = [
      "Ingrédients:",
      "- 1½ c. à s. d'huile d'olive",
      "- 2 × 400 g boîtes de tomates concassées",
      "- 2-3 gousses d'ail (facultatif)",
      "- sel, poivre",
    ].join("\n");

    const parsedLines = instagramBlock
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .map((line) => parsedMatchToInsertLine(parseIngredientLine(line, { language: "fr" })));

    // Blank recipe: replaces initial blank line
    let blankState = createInitialEditorState({ kind: "blank" });
    const blankGroupId = blankState.groups[0]?.localId ?? "";
    blankState = editorReducer(blankState, {
      type: "SET_META",
      patch: { title: "Sauce tomate express" },
    });
    blankState = editorReducer(blankState, {
      type: "INSERT_PARSED_LINES",
      groupId: blankGroupId,
      lines: parsedLines,
    });

    const lines = blankState.groups[0]?.lines ?? [];
    expect(lines).toHaveLength(5);
    // Stable unique localIds generated for every pasted line
    expect(new Set(lines.map((l) => l.localId)).size).toBe(5);
    expect(lines.every((l) => l.serverKey === undefined)).toBe(true);

    // Line 1: heading passes through as unspecified line
    expect(lines[0]).toMatchObject({
      nameText: "Ingrédients",
      quantityText: "",
      qtyOrigin: "unspecified",
    });
    // Line 2: 1½ c. à s. d'huile d'olive
    expect(lines[1]).toMatchObject({
      quantityText: "1,5",
      unitId: "tbsp_metric",
      nameText: "huile d'olive",
      qtyOrigin: "source",
      optional: false,
    });
    // Line 3: 2 × 400 g boîtes de tomates concassées
    expect(lines[2]).toMatchObject({
      quantityText: "2",
      packSizeText: "400",
      packUnitId: "g",
      unitId: "can",
      nameText: "tomates concassées",
      qtyOrigin: "source",
    });
    // Line 4: 2-3 gousses d'ail (facultatif)
    expect(lines[3]).toMatchObject({
      quantityText: "2-3",
      unitId: "clove",
      nameText: "ail",
      optional: true,
      note: "",
    });
    // Line 5: sel, poivre (kept as fixed seasoning pair)
    expect(lines[4]).toMatchObject({
      nameText: "sel, poivre",
      quantityText: "",
      unitId: null,
      qtyOrigin: "unspecified",
      note: "",
    });

    const built = buildEditorSubmitPayload(blankState);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const write = recipeWriteSchema.parse(built.payload.write);
    expect(write.groups[0]?.lines[1]).toMatchObject({
      quantityMin: 1.5,
      quantityMax: null,
      unitId: "tbsp_metric",
      nameText: "huile d'olive",
    });
    expect(write.groups[0]?.lines[2]).toMatchObject({
      quantityMin: 2,
      packSize: 400,
      packUnitId: "g",
      unitId: "can",
      nameText: "tomates concassées",
    });
    expect(write.groups[0]?.lines[3]).toMatchObject({
      quantityMin: 2,
      quantityMax: 3,
      unitId: "clove",
      optional: true,
    });

    // Appending pasted block onto an existing server RecipeView preserves all existing keys
    let existing = createInitialEditorState({ kind: "recipe", recipe: sampleRecipe });
    existing = editorReducer(existing, {
      type: "INSERT_PARSED_LINES",
      groupId: UUID_GROUP_1,
      lines: parsedLines.slice(1),
    });
    const existingBuilt = buildEditorSubmitPayload(existing);
    expect(existingBuilt.ok).toBe(true);
    if (!existingBuilt.ok || existingBuilt.payload.patch === null) return;
    const patch = recipePatchSchema.parse(existingBuilt.payload.patch);
    expect(patch.groups[0]?.key).toBe(UUID_GROUP_1);
    expect(patch.groups[0]?.lines.slice(0, 2).map((l) => l.key)).toEqual([
      UUID_LINE_1,
      UUID_LINE_2,
    ]);
    expect(patch.groups[0]?.lines.slice(2).every((l) => l.key === undefined)).toBe(true);
  });

  it("preserves all surviving UUID keys and version when reordering groups, moving lines, and editing title & cover", () => {
    const newCoverId = "0193a000-0000-7000-8000-000000000777";
    let state = createInitialEditorState({ kind: "recipe", recipe: sampleRecipe });

    state = editorReducer(state, {
      type: "SET_META",
      patch: { title: "Cookies revisités", imageAssetId: newCoverId },
    });
    state = editorReducer(state, {
      type: "MOVE_GROUP",
      groupId: UUID_GROUP_1,
      direction: "down",
    });
    state = editorReducer(state, {
      type: "MOVE_LINE",
      groupId: UUID_GROUP_1,
      lineId: UUID_LINE_1,
      direction: "down",
    });
    state = editorReducer(state, {
      type: "UPDATE_LINE",
      groupId: UUID_GROUP_1,
      lineId: UUID_LINE_1,
      patch: { quantityText: "300" },
    });
    state = editorReducer(state, {
      type: "MOVE_STEP",
      stepId: UUID_STEP_1,
      direction: "down",
    });

    const result = buildEditorSubmitPayload(state);
    expect(result.ok).toBe(true);
    if (!result.ok || result.payload.patch === null) return;

    const patch = recipePatchSchema.parse(result.payload.patch);
    expect(patch.version).toBe(sampleRecipe.version);
    expect(patch.title).toBe("Cookies revisités");
    expect(patch.imageAssetId).toBe(newCoverId);
    expect(patch.groups.map((g) => g.key)).toEqual([UUID_GROUP_2, UUID_GROUP_1]);
    expect(patch.groups[1]?.lines.map((l) => l.key)).toEqual([UUID_LINE_2, UUID_LINE_1]);
    expect(patch.groups[1]?.lines[1]?.quantityMin).toBe(300);
    expect(patch.steps.map((s) => s.key)).toEqual([UUID_STEP_2, UUID_STEP_1]);
  });

  it("supports review confirmation, full group/step/line delete+undo restoration, and rejects invalid ranges or empty titles", () => {
    let state = createInitialEditorState({ kind: "recipe", recipe: sampleRecipe });

    // Confirm estimated line -> qtyOrigin flips from "estimated" to "source"
    expect(state.groups[0]?.lines[1]?.qtyOrigin).toBe("estimated");
    state = editorReducer(state, {
      type: "CONFIRM_LINE_ESTIMATE",
      groupId: UUID_GROUP_1,
      lineId: UUID_LINE_2,
    });
    expect(state.groups[0]?.lines[1]?.qtyOrigin).toBe("source");

    // Delete a line, a step, and a group, then undo all three in LIFO order
    const snapshotBeforeDeletes = { groups: state.groups, steps: state.steps };

    state = editorReducer(state, {
      type: "REMOVE_LINE",
      groupId: UUID_GROUP_1,
      lineId: UUID_LINE_1,
    });
    expect(state.groups[0]?.lines.map((l) => l.serverKey)).toEqual([UUID_LINE_2]);

    state = editorReducer(state, { type: "REMOVE_STEP", stepId: UUID_STEP_1 });
    expect(state.steps.map((s) => s.serverKey)).toEqual([UUID_STEP_2]);

    state = editorReducer(state, { type: "REMOVE_GROUP", groupId: UUID_GROUP_1 });
    expect(state.groups.map((g) => g.serverKey)).toEqual([UUID_GROUP_2]);

    // Undo group removal
    state = editorReducer(state, { type: "UNDO" });
    expect(state.groups.map((g) => g.serverKey)).toEqual([UUID_GROUP_1, UUID_GROUP_2]);
    // Undo step removal
    state = editorReducer(state, { type: "UNDO" });
    expect(state.steps.map((s) => s.serverKey)).toEqual([UUID_STEP_1, UUID_STEP_2]);
    // Undo line removal
    state = editorReducer(state, { type: "UNDO" });
    expect(state.groups).toEqual(snapshotBeforeDeletes.groups);
    expect(state.steps).toEqual(snapshotBeforeDeletes.steps);

    // Invalid range (quantityMax < quantityMin) & empty title rejected cleanly
    state = editorReducer(state, { type: "SET_META", patch: { title: "" } });
    state = editorReducer(state, {
      type: "UPDATE_LINE",
      groupId: UUID_GROUP_1,
      lineId: UUID_LINE_1,
      patch: { quantityText: "4-2" },
    });

    const invalid = buildEditorSubmitPayload(state);
    expect(invalid.ok).toBe(false);
    if (invalid.ok) return;
    expect(invalid.errors.title).toBe("titleRequired");
    expect(invalid.errors.lines[UUID_LINE_1]?.quantity).toBe("invalidRange");
  });

  it("clears stale catalog match on material ingredient rename (P0-17) while preserving whitespace/case tweaks", () => {
    let state = createInitialEditorState({ kind: "recipe", recipe: sampleRecipe });
    expect(state.groups[0]?.lines[0]?.ingredientId).toBe(UUID_ING_FLOUR);
    expect(state.groups[0]?.lines[0]?.matchStatus).toBe("matched");

    // Case/whitespace tweak preserves catalog match
    state = editorReducer(state, {
      type: "UPDATE_LINE",
      groupId: UUID_GROUP_1,
      lineId: UUID_LINE_1,
      patch: { nameText: "  Farine " },
    });
    expect(state.groups[0]?.lines[0]?.ingredientId).toBe(UUID_ING_FLOUR);
    expect(state.groups[0]?.lines[0]?.matchStatus).toBe("matched");

    // Material rename ("farine" -> "beurre") MUST clear stale flour ID
    state = editorReducer(state, {
      type: "UPDATE_LINE",
      groupId: UUID_GROUP_1,
      lineId: UUID_LINE_1,
      patch: { nameText: "beurre" },
    });
    expect(state.groups[0]?.lines[0]).toMatchObject({
      nameText: "beurre",
      ingredientId: null,
      matchConfidence: null,
      matchedLabel: null,
      candidates: [],
      matchStatus: "unmatched",
    });
  });

  it("restores only the deleted entity on surgical UNDO without wiping later edits (P0-14)", () => {
    let state = createInitialEditorState({ kind: "recipe", recipe: sampleRecipe });

    // Delete line 1 ("farine") at index 0
    state = editorReducer(state, {
      type: "REMOVE_LINE",
      groupId: UUID_GROUP_1,
      lineId: UUID_LINE_1,
    });
    expect(state.groups[0]?.lines.map((l) => l.localId)).toEqual([UUID_LINE_2]);

    // Edit step 1 and remaining line 2 AFTER the deletion
    state = editorReducer(state, {
      type: "UPDATE_STEP",
      stepId: UUID_STEP_1,
      patch: { text: "Étape modifiée après suppression." },
    });
    state = editorReducer(state, {
      type: "UPDATE_LINE",
      groupId: UUID_GROUP_1,
      lineId: UUID_LINE_2,
      patch: { note: "concassées maison" },
    });

    // Surgical UNDO restores ONLY line 1 at index 0; step 1 and line 2 edits survive!
    state = editorReducer(state, { type: "UNDO" });
    expect(state.groups[0]?.lines.map((l) => l.localId)).toEqual([UUID_LINE_1, UUID_LINE_2]);
    expect(state.groups[0]?.lines[1]?.note).toBe("concassées maison");
    expect(state.steps[0]?.text).toBe("Étape modifiée après suppression.");
  });

  it("enforces all contract length and count bounds instead of silently truncating (P0-14)", () => {
    let state = createInitialEditorState({ kind: "blank" });
    const groupId = state.groups[0]?.localId ?? "";
    const lineId = state.groups[0]?.lines[0]?.localId ?? "";
    const stepId = state.steps[0]?.localId ?? "";

    state = editorReducer(state, {
      type: "SET_META",
      patch: {
        title: "a".repeat(301),
        description: "d".repeat(5001),
        cuisine: "c".repeat(101),
        yieldLabel: "y".repeat(121),
        sourceAuthor: "u".repeat(201),
      },
    });
    state = editorReducer(state, {
      type: "UPDATE_LINE",
      groupId,
      lineId,
      patch: {
        nameText: "n".repeat(201),
        note: "x".repeat(501),
        unitRaw: "r".repeat(101),
      },
    });
    state = editorReducer(state, {
      type: "UPDATE_STEP",
      stepId,
      patch: {
        sectionTitle: "s".repeat(201),
        text: "t".repeat(5001),
      },
    });

    const result = buildEditorSubmitPayload(state);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.title).toBe("titleTooLong");
    expect(result.errors.description).toBe("descriptionTooLong");
    expect(result.errors.cuisine).toBe("cuisineTooLong");
    expect(result.errors.yieldLabel).toBe("yieldTooLong");
    expect(result.errors.sourceAuthor).toBe("authorTooLong");
    expect(result.errors.lines[lineId]).toMatchObject({
      name: "ingredientNameTooLong",
      note: "noteTooLong",
      unitRaw: "unitRawTooLong",
    });
    expect(result.errors.steps[stepId]).toMatchObject({
      sectionTitle: "sectionTitleTooLong",
      text: "stepTextTooLong",
    });
  });

  it("handles estimate confirmation cleanly without resurrecting estimate flags on ≈ input (P1-19)", () => {
    let state = createInitialEditorState({
      kind: "draft",
      draft: {
        title: "Soupe",
        servings: 4,
        servingsEstimated: true,
        times: { prepMin: 10, cookMin: 20, totalMin: 30 },
        timesEstimated: true,
        groups: [
          {
            title: null,
            lines: [
              {
                rawText: "≈ 200 g carottes",
                nameText: "carottes",
                quantityMin: 200,
                unitId: "g",
                qtyOrigin: "estimated",
              },
            ],
          },
        ],
        steps: [{ text: "Cuire." }],
      },
    });
    const groupId = state.groups[0]?.localId ?? "";
    const lineId = state.groups[0]?.lines[0]?.localId ?? "";

    // Confirm servings independently -> times and line remain estimated
    state = editorReducer(state, { type: "CONFIRM_SERVINGS_ESTIMATE" });
    expect(state.servingsEstimated).toBe(false);
    expect(state.timesEstimated).toBe(true);
    expect(hasEstimatedFields(state)).toBe(true);

    // Confirm times independently
    state = editorReducer(state, { type: "CONFIRM_TIMES_ESTIMATE" });
    expect(state.timesEstimated).toBe(false);
    expect(hasEstimatedFields(state)).toBe(true);

    // Confirm line estimate, then type "≈ 250": must stay "source", never resurrect "estimated"
    state = editorReducer(state, { type: "CONFIRM_LINE_ESTIMATE", groupId, lineId });
    expect(hasEstimatedFields(state)).toBe(false);
    state = editorReducer(state, {
      type: "UPDATE_LINE",
      groupId,
      lineId,
      patch: { quantityText: "≈ 250" },
    });

    const built = buildEditorSubmitPayload(state);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.payload.write.groups[0]?.lines[0]?.quantityMin).toBe(250);
    expect(built.payload.write.groups[0]?.lines[0]?.qtyOrigin).toBe("source");
  });
});

it("commits unsubmitted quick-add text exactly once when saving", () => {
  const blank = createInitialEditorState({ kind: "blank" });
  const groupId = blank.groups[0]?.localId ?? "";
  const typing = editorReducer(blank, { type: "SET_QUICK_ADD", groupId, text: "2 tomates" });
  expect(typing.dirty).toBe(true);
  const saved = editorReducer(typing, { type: "COMMIT_QUICK_ADD", units: [] });
  expect(saved.groups[0]?.lines[0]).toMatchObject({ nameText: "tomates", quantityText: "2" });
  expect(saved.groups[0]?.quickAdd).toBe("");
  expect(editorReducer(saved, { type: "COMMIT_QUICK_ADD", units: [] })).toBe(saved);
  expect(editorReducer(saved, { type: "UNDO" }).groups[0]?.lines).toEqual(blank.groups[0]?.lines);
});

it("undoes a pasted batch by line id while preserving unrelated edits and order", () => {
  const initial = createInitialEditorState({ kind: "recipe", recipe: sampleRecipe });
  const paste = editorReducer(initial, {
    type: "INSERT_PARSED_LINES",
    groupId: UUID_GROUP_1,
    lines: ["2 tomates", "3 carottes"].map((text) =>
      parsedMatchToInsertLine(parseIngredientLine(text, { language: "fr" })),
    ),
  });
  const edited = editorReducer(paste, {
    type: "UPDATE_LINE",
    groupId: UUID_GROUP_1,
    lineId: UUID_LINE_1,
    patch: { nameText: "nouveau nom" },
  });
  const undone = editorReducer(edited, { type: "UNDO" });
  expect(undone.groups[0]?.lines.map((line) => line.localId)).toEqual([UUID_LINE_1, UUID_LINE_2]);
  expect(undone.groups[0]?.lines[0]?.nameText).toBe("nouveau nom");
  expect(undone.nextLocalSeq).toBe(paste.nextLocalSeq);
});
