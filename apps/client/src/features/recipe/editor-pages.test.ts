import { editorPage, firstErrorSection } from "./editor-pages";
import {
  buildEditorSubmitPayload,
  createInitialEditorState,
  type EditorValidationErrors,
  editorReducer,
} from "./editor-state";

const empty: EditorValidationErrors = { groups: {}, lines: {}, steps: {} };

it("opens the first invalid page even when another page is being edited", () => {
  const steps = { ...empty, steps: { s: { duration: "invalidStepDuration" } } } as const;
  const ingredients = { ...steps, lines: { l: { quantity: "invalidRange" } } } as const;
  expect(editorPage(firstErrorSection(steps))).toBe("steps");
  expect(editorPage(firstErrorSection(ingredients))).toBe("ingredients");
  expect(editorPage(firstErrorSection({ ...ingredients, servings: "invalidServings" }))).toBe(
    "basics",
  );
  expect(editorPage(firstErrorSection({ ...ingredients, title: "titleRequired" }))).toBe("basics");
});

it("routes collapsed optional fields to the correct part of the recipe card", () => {
  for (const [problem, section] of [
    [{ cuisine: "cuisineTooLong" }, "details"],
    [{ sourceUrl: "invalidSourceUrl" }, "source"],
    [{ tagsLimit: "tagsTooMany" }, "org"],
    [{ totalMin: "invalidMinutes" }, "servings"],
  ] as const) {
    const area = firstErrorSection({ ...empty, ...problem });
    expect(area).toBe(section);
    expect(editorPage(area)).toBe("basics");
  }
});

it("keeps a quick entry while editing a step and commits it with the other pages", () => {
  const initial = createInitialEditorState({ kind: "blank" });
  const group = initial.groups[0],
    step = initial.steps[0];
  if (!group || !step) throw new Error("Missing first page fields");
  const ingredients = editorReducer(initial, {
    type: "SET_QUICK_ADD",
    groupId: group.localId,
    text: "200 g de riz",
  });
  const instructions = editorReducer(ingredients, {
    type: "UPDATE_STEP",
    stepId: step.localId,
    patch: { text: "Cuire le riz." },
  });
  const info = editorReducer(instructions, {
    type: "SET_META",
    patch: { title: "Riz", servingsText: "2" },
  });
  const result = buildEditorSubmitPayload(
    editorReducer(info, { type: "COMMIT_QUICK_ADD", units: [] }),
  );
  expect(result.ok).toBe(true);
  if (result.ok)
    expect(result.payload.write).toMatchObject({
      title: "Riz",
      servings: 2,
      groups: [{ lines: [{ rawText: "200 g de riz" }] }],
      steps: [{ text: "Cuire le riz." }],
    });
});

it("commits multiline keyboard input as separate ingredients with one undo", () => {
  const initial = createInitialEditorState({ kind: "blank" });
  const groupId = initial.groups[0]?.localId ?? "";
  const draft = editorReducer(initial, {
    type: "SET_QUICK_ADD",
    groupId,
    text: "  2 tomates\r\n\n1 citron\n ",
  });
  const next = editorReducer(draft, { type: "COMMIT_QUICK_ADD", groupId, units: [] });
  expect(next.groups[0]?.lines.map((line) => line.rawTextOrigin)).toEqual([
    "2 tomates",
    "1 citron",
  ]);
  expect(next.groups[0]?.quickAdd).toBe("");
  expect(editorReducer(next, { type: "UNDO" }).groups[0]?.lines).toEqual(initial.groups[0]?.lines);
});
