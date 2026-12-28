import { describe, expect, it } from "vitest";
import type { AsrConfig } from "../../config/env";
import { createTranscriptionAdapter } from "./transcription-adapter";

const config: AsrConfig = {
  provider: "openai-compatible",
  model: "whisper-large-v3-turbo",
  baseUrl: "http://localhost:9000/v1",
  apiKey: undefined,
};
const input = { audio: Buffer.from("padded-data").subarray(7), mimeType: "audio/mp4" };

describe("speech transcription", () => {
  it("uses JSON for GPT transcription and preserves a sliced audio buffer and English hint", async () => {
    const adapter = createTranscriptionAdapter(
      { ...config, model: "gpt-transcribe" },
      async (_, init) => {
        const body = init?.body;
        if (!(body instanceof FormData)) throw new Error("Missing multipart form");
        const file = body.get("file");
        if (!(file instanceof File)) throw new Error("Missing audio");
        expect(await file.text()).toBe("data");
        expect(file.name).toBe("voice.m4a");
        expect(body.get("language")).toBe("en");
        expect(body.get("prompt")).toContain("teaspoon");
        expect(body.get("response_format")).toBe("json");
        expect(init?.redirect).toBe("error");
        return Response.json({ text: "Two eggs.", usage: { seconds: 4 } });
      },
    );

    await expect(adapter.transcribe({ ...input, language: "en-US" })).resolves.toMatchObject({
      text: "Two eggs.",
      durationSec: 4,
    });
  });

  it("recovers ordered speech from segments, ignoring noise and malformed timestamps", async () => {
    const adapter = createTranscriptionAdapter(config, async () =>
      Response.json({
        text: "  ",
        duration: -1,
        language: "fr\u0000",
        segments: [
          { start: 5, end: 9, text: " non, trois œufs. " },
          { start: -1, end: 5, text: "invalid" },
          { start: 10, end: 7, text: "invalid" },
          { start: 2, end: 1e40, text: "invalid" },
          { start: 0, end: 2, text: "[Musique]" },
          { start: 2, end: 5, text: " Deux œufs, " },
        ],
      }),
    );
    const result = await adapter.transcribe(input);
    expect(result.text).toBe("Deux œufs, non, trois œufs.");
    expect(result.durationSec).toBe(9);
    expect(result.language).toBeNull();
    expect(result.segments).toHaveLength(2);
  });

  it("preserves long dictation and uses the video duration when provider timing is missing", async () => {
    const text = "Mix in half a cup of flour. ".repeat(600).trim();
    const adapter = createTranscriptionAdapter(config, async () => Response.json({ text }));
    await expect(adapter.transcribe({ ...input, durationSec: 240 })).resolves.toMatchObject({
      text,
      durationSec: 240,
    });
  });

  it("does not mistake a repeated prompt or music annotations for spoken instructions", async () => {
    for (const echo of [false, true]) {
      const adapter = createTranscriptionAdapter(config, async (_, init) => {
        const form = init?.body;
        if (!(form instanceof FormData)) throw new Error("Missing multipart form");
        return Response.json({ text: echo ? form.get("prompt") : "♪ (silence) [music] ♫" });
      });
      const result = await adapter.transcribe({ ...input, language: "fr-FR" });
      expect(result.text).toBe("");
    }
  });

  it("bounds the body while streaming, cancels remaining bytes and avoids retries", async () => {
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(512 * 1024));
      },
      cancel() {
        cancelled = true;
      },
    });
    const adapter = createTranscriptionAdapter(config, async () => new Response(stream));
    await expect(adapter.transcribe(input)).rejects.toMatchObject({
      code: "PROVIDER_UNAVAILABLE",
      details: { retryable: false },
    });
    expect(cancelled).toBe(true);
  });

  it.each([413, 415, 422])("classifies rejected audio (HTTP %i) as unsupported", async (status) => {
    const adapter = createTranscriptionAdapter(config, async () => new Response(null, { status }));
    await expect(adapter.transcribe(input)).rejects.toMatchObject({
      code: "UNSUPPORTED_FILE",
      status: 422,
    });
  });

  it.each([
    [400, false],
    [401, false],
    [408, true],
    [429, true],
    [503, true],
  ] as const)("classifies HTTP %i with retryable=%s", async (status, retryable) => {
    const adapter = createTranscriptionAdapter(config, async () => new Response(null, { status }));
    await expect(adapter.transcribe(input)).rejects.toMatchObject({
      code: "PROVIDER_UNAVAILABLE",
      details: { retryable },
    });
  });

  it("distinguishes malformed provider responses from queue cancellation", async () => {
    const adapter = createTranscriptionAdapter(config, async () => new Response("{"));
    await expect(adapter.transcribe(input)).rejects.toMatchObject({
      code: "PROVIDER_UNAVAILABLE",
      details: { retryable: true },
    });
    const controller = new AbortController();
    const pending = createTranscriptionAdapter(config, async (_, init) => {
      controller.abort();
      init?.signal?.throwIfAborted();
      return Response.json({ text: "unexpected" });
    });
    await expect(pending.transcribe({ ...input, signal: controller.signal })).rejects.toMatchObject(
      {
        name: "AbortError",
      },
    );
  });
});
