import { Readable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import type { AiPort, TranscriptionPort } from "../../../../../infra/adapters/ai/port";
import { AppError } from "../../../../../kit/errors/app-error";
import { staleAttempt } from "../run-attempt";
import { asset, recipe, speech } from "../test-support";
import { recipeModel } from "./recipe";
import { speechReader } from "./speech";

const visual = {
  intent: "extract",
  evidenceText: "Notes",
  images: [{ label: "Page 1", data: Buffer.from("photo"), mimeType: "image/jpeg" }],
} as const;
const audio = { ...asset("memo"), mimeType: "audio/mpeg" };
const track = {
  buffer: Buffer.from("clip"),
  mimeType: "audio/mpeg",
  bytes: 4,
  filename: "clip.mp3",
} as const;

const fixture = (maxImages?: number, enabled = true) => {
  const checkCurrent = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const controller = new AbortController();
  const attempt = { signal: controller.signal, checkCurrent };
  const extract = vi.fn<AiPort["extractOrGenerateRecipe"]>().mockResolvedValue(recipe);
  const ai: AiPort = { enabled, canEscalate: true, maxImages, extractOrGenerateRecipe: extract };
  const model = recipeModel(ai, attempt);
  const transcribe = vi
    .fn<TranscriptionPort["transcribe"]>()
    .mockResolvedValue(speech("Fry the eggs."));
  const reader = speechReader(
    { ai, transcription: { enabled: true, transcribe } },
    attempt,
    {
      stat: async () => ({ bytes: 4 }),
      openReadStream: () => Readable.from([Buffer.from("memo")]),
    },
    "en",
  );
  return { model, extract, transcribe, reader, controller, checkCurrent };
};

describe("capture providers", () => {
  it("skips transcription when queued media cannot be converted", async () => {
    const off = fixture(undefined, false);
    await expect(off.reader.transcribeRecording(audio)).resolves.toMatchObject({
      reasonCode: "AI_UNCONFIGURED",
    });
    await expect(off.reader.transcribeTrack(track, 5)).resolves.toBeNull();
    expect(off.transcribe).not.toHaveBeenCalled();
    const limited = fixture(3);
    await expect(limited.reader.transcribeTrack(track, 5)).resolves.toBeNull();
    expect(limited.transcribe).not.toHaveBeenCalled();
    await limited.reader.transcribeRecording(audio);
    expect(limited.transcribe).toHaveBeenCalledOnce();
  });

  it("rejects excess pages without sending a partial recipe", async () => {
    const { model, extract } = fixture(3);
    const result = await model({
      ...visual,
      images: Array.from({ length: 4 }, () => visual.images[0]),
    });
    expect(result).toMatchObject({
      kind: "needs_input",
      errorMessage: expect.stringContaining("at most 3"),
    });
    expect(extract).not.toHaveBeenCalled();
  });

  it("checks ownership immediately before an extraction", async () => {
    const { checkCurrent, model, extract } = fixture();
    checkCurrent.mockRejectedValueOnce(staleAttempt);
    await expect(model(visual)).rejects.toBe(staleAttempt);
    expect(extract).not.toHaveBeenCalled();
  });

  it("checks ownership after reading an audio recording", async () => {
    const { checkCurrent, reader, transcribe } = fixture();
    checkCurrent.mockRejectedValueOnce(staleAttempt);
    await expect(reader.transcribeRecording(audio)).rejects.toBe(staleAttempt);
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("checks ownership again before escalating an unreadable photo", async () => {
    const { checkCurrent, model, extract } = fixture();
    extract.mockResolvedValueOnce({ ...recipe, unreadableHandwriting: true });
    checkCurrent.mockResolvedValueOnce(undefined).mockRejectedValueOnce(staleAttempt);
    await expect(model(visual)).rejects.toBe(staleAttempt);
    expect(extract).toHaveBeenCalledOnce();
  });

  it("does not turn cancellation during escalation into a successful draft", async () => {
    const { model, extract, controller } = fixture();
    extract
      .mockResolvedValueOnce({ ...recipe, unreadableHandwriting: true })
      .mockImplementationOnce(async () => {
        controller.abort();
        return recipe;
      });
    await expect(model(visual)).rejects.toMatchObject({ name: "AbortError" });
  });

  it("escalates invalid visual output once", async () => {
    const { model, extract } = fixture();
    extract.mockRejectedValueOnce(
      new AppError({
        code: "PROVIDER_UNAVAILABLE",
        status: 503,
        message: "Invalid output",
        details: { invalidOutput: true, retryable: false },
      }),
    );
    await expect(model(visual)).resolves.toEqual(recipe);
    expect(extract).toHaveBeenCalledTimes(2);
    expect(extract.mock.calls[1]?.[0].escalate).toBe(true);
  });

  it("does not escalate a rate limit", async () => {
    const { model, extract } = fixture();
    const outage = Object.assign(new Error("invalid json output"), { statusCode: 429 });
    extract.mockRejectedValueOnce(outage);
    await expect(model(visual)).rejects.toBe(outage);
    expect(extract).toHaveBeenCalledOnce();
  });

  it("forwards the recording, language and cancellation signal", async () => {
    const { controller, reader, transcribe } = fixture();
    const { signal } = controller;
    await reader.transcribeRecording(audio);
    await reader.transcribeTrack(track, 200);
    expect(transcribe.mock.calls[0]?.[0]).toMatchObject({
      audio: Buffer.from("memo"),
      language: "en",
      signal,
    });
    expect(transcribe.mock.calls[1]?.[0]).toMatchObject({
      audio: track.buffer,
      filename: track.filename,
      durationSec: 200,
    });
    expect(transcribe).toHaveBeenCalledTimes(2);
  });

  it("propagates voice outages but lets video use its frames", async () => {
    const { reader, transcribe } = fixture();
    transcribe.mockRejectedValue(new Error("Outage"));
    await expect(reader.transcribeRecording(audio)).rejects.toThrow("Outage");
    await expect(reader.transcribeTrack(track, 5)).resolves.toMatchObject({
      reasonCode: "UNREADABLE_MEDIA",
    });
  });

  it("keeps a readable draft if the secondary model is unavailable", async () => {
    const { model, extract } = fixture();
    extract
      .mockResolvedValueOnce({ ...recipe, unreadableHandwriting: true })
      .mockRejectedValueOnce(new Error("Service unavailable"));
    await expect(model(visual)).resolves.toMatchObject({ unreadableHandwriting: true });
    expect(extract).toHaveBeenCalledTimes(2);
  });

  it("does not escalate malformed text output", async () => {
    const { model, extract } = fixture();
    const invalid = new Error("invalid json output");
    extract.mockRejectedValue(invalid);
    await expect(model({ intent: "extract", evidenceText: "Rice" })).rejects.toBe(invalid);
    expect(extract).toHaveBeenCalledOnce();
  });
});
