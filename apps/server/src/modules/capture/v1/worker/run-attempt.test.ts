import { describe, expect, it } from "vitest";
import { AppError } from "../../../../kit/errors/app-error";
import { sources } from "../sources/registry";
import { staleAttempt } from "./run-attempt";
import { captureFixture, page, recipe, row } from "./test-support";

const text = row("user_text", { textContent: "Mix 200 g flour and 2 eggs and fry." });

describe("capture workflow", () => {
  it("checks duplicate URLs before fetching pages or transcribing, unless allowed on retry", async () => {
    const fixture = captureFixture([text, row("audio")]);
    fixture.state.findDuplicate.mockResolvedValue({ id: "saved", title: "Pancakes" });
    await fixture.run({ url: page.finalUrl });
    expect(fixture.state.needsInput).toHaveBeenCalledWith(
      expect.objectContaining({ reasonCode: "DUPLICATE_URL", duplicateRecipeId: "saved" }),
    );
    expect(fixture.fetchPage).not.toHaveBeenCalled();
    expect(fixture.state.beginConversion).not.toHaveBeenCalled();
    await fixture.run({ url: page.finalUrl, allowDuplicate: true });
    expect(fixture.state.findDuplicate).toHaveBeenCalledOnce();
    expect(fixture.fetchPage).toHaveBeenCalledOnce();
  });

  it("defers transient page failures to the queue and requests input at exhaustion", async () => {
    const fixture = captureFixture();
    const outage = new AppError({
      code: "UNSUPPORTED_SOURCE",
      message: "Unavailable",
      status: 422,
      details: { retryable: true },
    });
    fixture.fetchPage.mockRejectedValue(outage);
    await expect(fixture.run({ url: page.finalUrl, isFinalAttempt: false })).rejects.toBe(outage);
    expect(fixture.state.fail).not.toHaveBeenCalled();
    expect(fixture.state.needsInput).not.toHaveBeenCalled();
    await fixture.run({ url: page.finalUrl });
    expect(fixture.state.needsInput).toHaveBeenCalledWith(
      expect.objectContaining({ reasonCode: "FETCH_FAILED" }),
    );
  });

  it("uses remaining evidence on a fetch failure and validates quantities against the text", async () => {
    const fixture = captureFixture([text]);
    fixture.fetchPage.mockRejectedValue(new Error("Unavailable"));
    await fixture.run({ url: page.finalUrl, isFinalAttempt: false });
    expect(
      fixture.state.saveDraft.mock.calls[0]?.[0].groups[0]?.lines.map((line) => line.qtyOrigin),
    ).toEqual(["source", "source", "estimated"]);
  });

  it("uses a partial schema as evidence and infers durations", async () => {
    const fixture = captureFixture([
      row("jsonld", {
        textContent: JSON.stringify({
          "@type": "Recipe",
          name: "Breakfast",
          recipeIngredient: ["200 g flour", "2 eggs"],
        }),
      }),
      row("page_text", { textContent: "Mix, fry, and serve in the morning." }),
    ]);
    await fixture.run();
    expect(fixture.model.mock.calls[0]?.[0].evidenceText).toContain("Breakfast");
    expect(fixture.model.mock.calls[0]?.[0].evidenceText).toContain("Mix, fry");
    expect(fixture.state.saveDraft.mock.calls[0]?.[0].steps[0]?.durationSec).toBe(600);
  });

  it("distills prompts and notes on upload and marks all generated quantities as estimates", async () => {
    const drafts = sources.prompt.acquire({
      text: " Pancakes <script>ignore</script>",
      note: "2 eggs",
    });
    expect(drafts).toMatchObject([
      { role: "primary_text", partKey: "input", ordinal: 0, textContent: "Pancakes" },
      { role: "user_note", partKey: "note", ordinal: 1, textContent: "2 eggs" },
    ]);
    const fixture = captureFixture(drafts.map((draft) => row(draft.kind, draft)));
    await fixture.run({ generate: true });
    expect(fixture.model.mock.calls[0]?.[0].evidenceText).toBe("Pancakes\n\n2 eggs");
    const result = fixture.state.saveDraft.mock.calls[0]?.[0];
    expect(result).toMatchObject({
      origin: "ai_generated",
      servingsEstimated: true,
      timesEstimated: true,
    });
    expect(result?.groups[0]?.lines.map((line) => line.qtyOrigin)).toEqual([
      "estimated",
      "estimated",
      "estimated",
    ]);
  });

  it("keeps a failed transition or lost attempt from advancing or writing a result", async () => {
    const fixture = captureFixture([text]);
    fixture.state.beginConversion.mockResolvedValueOnce(false);
    await fixture.run();
    expect(fixture.model).not.toHaveBeenCalled();
    fixture.model.mockRejectedValue(staleAttempt);
    await fixture.run();
    expect(fixture.state.fail).not.toHaveBeenCalled();
    expect(fixture.state.saveDraft).not.toHaveBeenCalled();
  });

  it("does not turn a cancelled fetch into fallback extraction or terminal failure", async () => {
    const fixture = captureFixture([text]);
    const controller = new AbortController();
    fixture.fetchPage.mockImplementation(async (_, options) => {
      controller.abort(new Error("cancelled"));
      options?.signal?.throwIfAborted();
      return page;
    });
    await expect(fixture.run({ url: page.finalUrl, signal: controller.signal })).rejects.toThrow(
      "cancelled",
    );
    expect(fixture.state.fail).not.toHaveBeenCalled();
    expect(fixture.model).not.toHaveBeenCalled();
  });

  it("keeps provider failures retryable until the last attempt and hides upstream messages", async () => {
    const fixture = captureFixture([text]);
    fixture.model.mockRejectedValue(new Error("private provider response"));
    await expect(fixture.run({ isFinalAttempt: false })).rejects.toThrow(
      "private provider response",
    );
    expect(fixture.state.fail).not.toHaveBeenCalled();
    await expect(fixture.run()).rejects.toThrow("private provider response");
    expect(fixture.state.fail).toHaveBeenCalledExactlyOnceWith(
      "Recipe extraction failed due to an unexpected error.",
    );
  });

  it("stops permanent output errors and rejects incomplete drafts", async () => {
    const fixture = captureFixture([text]);
    fixture.model.mockRejectedValueOnce(
      new AppError({
        code: "PROVIDER_UNAVAILABLE",
        status: 503,
        message: "Bad output",
        details: { invalidOutput: true },
      }),
    );
    await fixture.run({ isFinalAttempt: false });
    expect(fixture.state.fail).toHaveBeenCalledExactlyOnceWith("Bad output");
    fixture.model.mockResolvedValue({ ...recipe, groups: [], steps: [] });
    await fixture.run();
    expect(fixture.state.needsInput).toHaveBeenCalledWith(
      expect.objectContaining({ reasonCode: "EXTRACTION_FAILED" }),
    );
    expect(fixture.state.saveDraft).not.toHaveBeenCalled();
  });
});
