import { captureSummarySchema } from "@forkcast/core/contracts";
import { describe, expect, it } from "vitest";
import { type CaptureSummaryRow, toCaptureSummary } from "./capture-view";

const row: CaptureSummaryRow = {
  id: "01940000-0000-7000-8000-000000000011",
  inputKind: "text",
  intent: "extract",
  status: "needs_input",
  runNo: 1,
  sourceKind: null,
  sourceUrl: null,
  titleHint: null,
  reasonCode: "BUDGET_REACHED",
  errorMessage: "Retired server message",
  draftVersion: 0,
  committedRecipeId: null,
  duplicateRecipeId: null,
  supersedesId: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("capture summaries across server versions", () => {
  it("keeps an older import readable without its obsolete failure message", () => {
    const summary = captureSummarySchema.parse(toCaptureSummary(row));
    expect(summary).toMatchObject({
      id: row.id,
      status: "needs_input",
      reasonCode: "EXTRACTION_FAILED",
      errorMessage: null,
    });
  });

  it("keeps current recovery reasons and messages intact", () => {
    const current = {
      ...row,
      reasonCode: "INSUFFICIENT_CONTENT",
      errorMessage: "Add instructions",
    };
    expect(toCaptureSummary(current)).toMatchObject({
      reasonCode: current.reasonCode,
      errorMessage: current.errorMessage,
    });
  });
});
