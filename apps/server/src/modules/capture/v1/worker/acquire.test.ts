import { describe, expect, it, vi } from "vitest";
import type { VideoProcessResult } from "../../../../infra/adapters/media/port";
import { needsInput } from "../domain/outcome";
import { sources } from "../sources/registry";
import { asset, captureFixture, complete, page, recipe, row, speech } from "./test-support";

const expiresAt = new Date("2100-01-01T00:00:00Z");
const clip = {
  ok: true,
  durationMs: 65_000,
  width: 640,
  height: 480,
  hasAudio: true,
  audio: { buffer: Buffer.from("audio"), mimeType: "audio/mpeg", bytes: 5, filename: "clip.mp3" },
  frames: [0, 65000].map((timeMs) => ({
    mimeType: "image/jpeg" as const,
    width: 320,
    height: 240,
    timeMs,
    buffer: Buffer.from("frame"),
    bytes: 5,
  })),
} satisfies VideoProcessResult;

const attachment = (kind: "video" | "audio" | "image", ordinal: number) =>
  row(kind, {
    id: `attachment-${ordinal}`,
    partKey: `file:${ordinal}`,
    ordinal,
    asset: asset(`${kind}${ordinal}`),
    expiresAt: kind === "image" ? null : expiresAt,
  });

describe("ordered capture acquisition", () => {
  it("limits model ingredients once, after matching, without splitting an emoji", async () => {
    const prefix = "x".repeat(499);
    const fixture = captureFixture([
      row("user_text", { textContent: "Mix 200 g flour and 2 eggs." }),
    ]);
    fixture.model.mockResolvedValue({
      ...recipe,
      groups: [{ title: null, lines: [`${prefix}🍋`] }],
    });
    await fixture.run();
    expect(fixture.state.saveDraft.mock.calls[0]?.[0].groups[0]?.lines[0]?.rawText).toBe(prefix);
  });

  it("uses the photo prompt when the only inherited frame has expired", async () => {
    const fixture = captureFixture([
      row("frame", { inheritedFromId: "old", expiresAt: new Date(0), asset: asset("old") }),
      attachment("image", 0),
    ]);
    fixture.ports.image.normalize = async () => null;
    await fixture.run({ replaces: "old" });
    expect(fixture.loadImage).toHaveBeenCalledExactlyOnceWith(asset("image0"));
    expect(fixture.model.mock.calls[0]?.[0]).toMatchObject({
      mediaMode: "photo_pages",
      images: [{ label: "Page 1" }],
    });
  });

  it("uses text alone when the last inherited frame is missing from storage", async () => {
    const fixture = captureFixture([
      row("frame", { inheritedFromId: "old", expiresAt, asset: asset("old") }),
      row("user_text", { textContent: "Mix 200 g flour and 2 eggs." }),
    ]);
    fixture.loadImage.mockResolvedValue(null);
    await fixture.run({ replaces: "old" });
    expect(fixture.loadImage).toHaveBeenCalledExactlyOnceWith(asset("old"));
    expect(fixture.model).toHaveBeenCalledOnce();
    const input = fixture.model.mock.calls[0]?.[0];
    expect(input?.evidenceText).toBe("Mix 200 g flour and 2 eggs.");
    expect(input?.images).toBeUndefined();
    expect(input?.mediaMode).toBeUndefined();
  });

  it("keeps a fetched recipe when a companion recording contains no speech", async () => {
    const fixture = captureFixture([attachment("audio", 0)]);
    fixture.fetchPage.mockResolvedValue({ ...page, jsonLd: [complete] });
    fixture.ports.voice.transcribeRecording = async () => speech("");
    await fixture.run({ url: page.finalUrl });
    expect(fixture.state.saveDraft.mock.calls[0]?.[0].title).toBe("Rice");
    expect(fixture.state.needsInput).not.toHaveBeenCalled();
    expect(fixture.model).not.toHaveBeenCalled();
  });

  it("keeps the speech-specific message for a silent recording without a companion", async () => {
    const fixture = captureFixture([attachment("audio", 0)]);
    fixture.ports.voice.transcribeRecording = async () => speech(" ");
    await fixture.run();
    expect(fixture.state.needsInput).toHaveBeenCalledWith(
      expect.objectContaining({
        reasonCode: "INSUFFICIENT_CONTENT",
        errorMessage: "No speech was detected in the recording",
      }),
    );
    expect(fixture.model).not.toHaveBeenCalled();
  });

  it("merges all parts into one extraction, keeping inherited evidence, track and voice transcripts distinct", async () => {
    const order: string[] = [];
    const fixture = captureFixture([
      row("page_meta", {
        inheritedFromId: "old",
        textContent: "Pancakes",
        meta: { author: "@cook" },
      }),
      row("transcript", {
        inheritedFromId: "old",
        partKey: "inherited:file:0",
        textContent: "Add vanilla.",
      }),
      ...sources.text
        .acquire({ text: "200 g flour", note: "Serve warm" })
        .map((draft) => row(draft.kind, draft)),
      attachment("video", 0),
      attachment("image", 1),
      attachment("audio", 2),
      attachment("image", 3),
    ]);
    fixture.ports.image.normalize = async (_, photo) => {
      order.push(photo.id);
      return null;
    };
    fixture.ports.voice.transcribeRecording = async () => {
      order.push("voice");
      return speech("Add 300 ml milk. chef@example.test");
    };
    fixture.ports.video.decode = async () => {
      order.push("video");
      return clip;
    };
    fixture.ports.video.transcribeTrack = async () => {
      order.push("track");
      return speech("Mix with 2 eggs.");
    };
    fixture.ports.saveFrames = async (video, batch) => {
      expect(batch.expiresAt).toBe(expiresAt);
      expect(fixture.writes.map((write) => write.role)).toEqual(["video_audio_transcript"]);
      for (const [ordinal, frame] of batch.video.frames.entries()) {
        fixture.evidence.push(
          row("frame", {
            partKey: `${video.partKey}:frame`,
            ordinal,
            expiresAt,
            meta: { timeMs: frame.timeMs, totalFrames: 2 },
            asset: asset(`frame${ordinal}`),
          }),
        );
      }
    };
    const url = "https://instagram.com/reel/ABC123/?from=phone";
    await fixture.run({ url, replaces: "old" });
    expect(order).toEqual(["video", "track", "image1", "voice", "image3"]);
    expect(fixture.fetchPage).not.toHaveBeenCalled();
    expect(fixture.writes).toMatchObject([
      { kind: "transcript", role: "video_audio_transcript", partKey: "file:0", ordinal: 0 },
      {
        kind: "transcript",
        role: "audio_transcript",
        partKey: "file:2",
        ordinal: 2,
        meta: { segments: [{ text: "Add 300 ml milk. [redacted-email]" }] },
      },
    ]);
    expect(fixture.model).toHaveBeenCalledOnce();
    const input = fixture.model.mock.calls[0]?.[0];
    expect(input?.mediaMode).toBe("video_frames");
    expect(input?.images?.map((image) => image.label)).toEqual([
      "Frame 1 (0:00)",
      "Frame 2 (1:05)",
      "Page 1",
      "Page 2",
    ]);
    expect(input?.evidenceText).toBe(
      "Pancakes\nAdd vanilla.\n200 g flour\nMix with 2 eggs.\nServe warm\nAdd 300 ml milk. [redacted-email]",
    );
    expect(fixture.state.saveDraft.mock.calls[0]?.[0].source).toEqual({
      kind: "social",
      url,
      author: "@cook",
    });
  });

  it("reuses complete frames and transcripts, even if a recording has since expired", async () => {
    const fixture = captureFixture([
      attachment("video", 0),
      { ...attachment("audio", 1), expiresAt: new Date(0) },
      row("transcript", { partKey: "file:1", ordinal: 1, textContent: "Fry in butter." }),
      row("frame", {
        partKey: "file:0:frame",
        meta: { totalFrames: 1 },
        asset: asset("frame"),
        expiresAt,
      }),
    ]);
    fixture.ports.video.exists = async () => true;
    await fixture.run();
    expect(fixture.model.mock.calls[0]?.[0].evidenceText).toBe("Fry in butter.");
    expect(fixture.writes).toHaveLength(0);
    expect(fixture.state.saveDraft).toHaveBeenCalledOnce();
  });

  it("rebuilds incomplete frame sets without paying for the same track again", async () => {
    const fixture = captureFixture([
      attachment("video", 0),
      row("transcript", { partKey: "file:0", textContent: "Mix 2 eggs and 200 g flour." }),
      row("frame", { partKey: "file:0:frame", meta: { totalFrames: 2 }, asset: asset("frame") }),
    ]);
    const saveFrames = vi.fn<typeof fixture.ports.saveFrames>().mockResolvedValue(undefined);
    fixture.ports.saveFrames = saveFrames;
    fixture.ports.video.decode = async () => clip;
    await fixture.run();
    expect(saveFrames).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ partKey: "file:0" }),
      { video: clip, expiresAt },
    );
    expect(fixture.writes).toHaveLength(0);
  });

  it("can extract from frames if the optional soundtrack cannot be transcribed", async () => {
    const fixture = captureFixture([attachment("video", 0)]);
    fixture.ports.video.decode = async () => clip;
    fixture.ports.video.transcribeTrack = async () =>
      needsInput("UNREADABLE_MEDIA", "Unreadable audio");
    fixture.ports.saveFrames = async () => {
      fixture.evidence.push(
        row("frame", { asset: asset("frame"), partKey: "file:0:frame", expiresAt }),
      );
    };
    await fixture.run();
    expect(fixture.state.saveDraft.mock.calls[0]?.[0].warnings.join(" ")).toContain(
      "Audio track transcription failed",
    );
    expect(fixture.model.mock.calls[0]?.[0].images).toHaveLength(1);
  });

  it("lets a replacement skip broken inherited parts while keeping all current pages", async () => {
    const fixture = captureFixture([
      row("user_text", { textContent: "Mix 2 eggs and 200 g flour." }),
      row("audio", { inheritedFromId: "old", asset: asset("old") }),
      row("video", { inheritedFromId: "old", asset: null }),
      row("image", { inheritedFromId: "old", asset: asset("old") }),
      ...Array.from({ length: 10 }, (_, index) => attachment("image", index)),
    ]);
    fixture.ports.voice.transcribeRecording = async () =>
      needsInput("ASR_UNCONFIGURED", "Unavailable");
    fixture.ports.image.normalize = async () => null;
    await fixture.run({ replaces: "old" });
    expect(fixture.model.mock.calls[0]?.[0].images?.map((item) => item.data.toString())).toEqual(
      Array.from({ length: 10 }, (_, index) => `image${index}`),
    );
    expect(fixture.state.saveDraft.mock.calls[0]?.[0].warnings.join(" ")).toContain("ten-page");
  });

  it("does not bypass missing direct audio or send undecodable inherited photos", async () => {
    const direct = captureFixture([row("audio", { asset: null })]);
    await direct.run();
    expect(direct.state.needsInput).toHaveBeenCalledWith(
      expect.objectContaining({ reasonCode: "MEDIA_EXPIRED" }),
    );
    const replacement = captureFixture([
      row("image", { asset: asset("bad"), inheritedFromId: "old" }),
      row("user_text", { textContent: "Mix 200 g flour and 2 eggs." }),
    ]);
    replacement.ports.image.normalize = async () => needsInput("UNREADABLE_MEDIA", "Broken");
    await replacement.run({ replaces: "old" });
    expect(replacement.loadImage).not.toHaveBeenCalled();
    expect(replacement.model).toHaveBeenCalledOnce();
  });
});
