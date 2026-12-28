import type { EditorValidationErrors } from "./editor-state";

export type EditorPage = "basics" | "ingredients" | "steps";
export type SectionKey =
  | "title"
  | "servings"
  | "ingredients"
  | "steps"
  | "details"
  | "org"
  | "source";

export const editorPage = (section: SectionKey): EditorPage =>
  section === "ingredients" || section === "steps" ? section : "basics";

export const firstErrorSection = (errs: EditorValidationErrors): SectionKey => {
  if (errs.title || errs.description) return "title";
  if (errs.servings || errs.yieldLabel || errs.prepMin || errs.cookMin || errs.totalMin) {
    return "servings";
  }
  if (
    errs.groupsLimit ||
    Object.keys(errs.groups).length > 0 ||
    Object.keys(errs.lines).length > 0
  ) {
    return "ingredients";
  }
  if (errs.stepsLimit || Object.keys(errs.steps).length > 0) return "steps";
  if (errs.cuisine) return "details";
  if (errs.tagsLimit || errs.collectionsLimit) return "org";
  return "source";
};
