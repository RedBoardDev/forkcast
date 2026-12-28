import { captureMetaSchema } from "@forkcast/core/contracts";
import {
  appendMediaPages,
  buildImageCapturePayload,
  buildVideoCapturePayload,
  formatMediaDuration,
  formatMegabytes,
  isVideoDurationExceeded,
  MAX_CAPTURE_PAGES,
  moveMediaPage,
  normalizePickedImage,
  normalizePickedVideo,
  parseMediaCaptureKind,
  removeMediaPage,
} from "./media-capture";

describe("media-capture helpers", () => {
  it("parses route kind with image as default", () => {
    expect(parseMediaCaptureKind("video")).toBe("video");
    expect(parseMediaCaptureKind("image")).toBe("image");
    expect(parseMediaCaptureKind(undefined)).toBe("image");
    expect(parseMediaCaptureKind("other")).toBe("image");
  });

  it("appends, clamps to 10 pages, reorders, and removes pages preserving order", () => {
    const initial = [
      normalizePickedImage({ uri: "file:///p1.jpg", fileName: "p1.jpg" }, 0, "p-1"),
      normalizePickedImage({ uri: "file:///p2.png", fileName: "p2.png" }, 1, "p-2"),
      normalizePickedImage({ uri: "file:///p3.webp" }, 2, "p-3"),
    ];

    expect(initial[0]).toMatchObject({ mimeType: "image/jpeg", filename: "p1.jpg" });
    expect(initial[1]).toMatchObject({ mimeType: "image/png", filename: "p2.png" });
    expect(initial[2]).toMatchObject({ mimeType: "image/webp", filename: "p3.webp" });

    const movedLeft = moveMediaPage(initial, "p-3", "left");
    expect(movedLeft.map((p) => p.localId)).toEqual(["p-1", "p-3", "p-2"]);

    const movedRight = moveMediaPage(movedLeft, "p-1", "right");
    expect(movedRight.map((p) => p.localId)).toEqual(["p-3", "p-1", "p-2"]);

    // Boundary moves are no-ops
    expect(moveMediaPage(movedRight, "p-3", "left").map((p) => p.localId)).toEqual([
      "p-3",
      "p-1",
      "p-2",
    ]);

    const afterRemove = removeMediaPage(movedRight, "p-1");
    expect(afterRemove.map((p) => p.localId)).toEqual(["p-3", "p-2"]);

    const extra = Array.from({ length: 12 }, (_, idx) =>
      normalizePickedImage({ uri: `file:///extra-${idx}.jpg` }, idx, `extra-${idx}`),
    );
    const clamped = appendMediaPages(afterRemove, extra);
    expect(clamped.pages).toHaveLength(MAX_CAPTURE_PAGES);
    expect(clamped.truncatedCount).toBe(4);
  });

  it("builds valid ordered multi-page image capture payloads with optional supersedesId and URL", () => {
    const supersedesId = "0195f7a2-5b6c-7000-8000-000000000055";
    const pages = [
      normalizePickedImage({ uri: "file:///a.heic", fileName: "page-a.heic" }, 0, "id-a"),
      normalizePickedImage({ uri: "file:///b.jpg", fileName: "page-b.jpg" }, 1, "id-b"),
    ];

    const payload = buildImageCapturePayload({
      pages,
      note: "  3 gousses d'ail  ",
      url: "https://www.instagram.com/reel/abc/",
      supersedesId,
    });

    const parsedMeta = captureMetaSchema.parse(payload.meta);
    expect(parsedMeta.inputKind).toBe("image");
    expect(parsedMeta.intent).toBe("extract");
    expect(parsedMeta.note).toBe("3 gousses d'ail");
    expect(parsedMeta.url).toBe("https://www.instagram.com/reel/abc/");
    expect(parsedMeta.supersedesId).toBe(supersedesId);
    expect(parsedMeta.files).toEqual([
      { ordinal: 0, role: "image", mimeType: "image/heic", filename: "page-a.heic" },
      { ordinal: 1, role: "image", mimeType: "image/jpeg", filename: "page-b.jpg" },
    ]);
    expect(payload.files.map((f) => f.filename)).toEqual(["page-a.heic", "page-b.jpg"]);
  });

  it("normalizes video metadata on native (ms) and web (seconds), enforces 5 min max, and builds payload", () => {
    const nativeVideo = normalizePickedVideo({
      uri: "file:///rec.mov",
      fileName: "screen.mov",
      duration: 95_000,
      fileSize: 12_582_912,
    });
    expect(nativeVideo).toMatchObject({
      mimeType: "video/quicktime",
      filename: "screen.mov",
      durationMs: 95_000,
    });
    expect(isVideoDurationExceeded(nativeVideo.durationMs)).toBe(false);
    expect(formatMediaDuration(nativeVideo.durationMs)).toBe("01:35");
    expect(formatMegabytes(nativeVideo.fileSizeBytes)).toBe("12");

    const webLongVideo = normalizePickedVideo(
      {
        uri: "blob:https://cook.test/123",
        mimeType: "video/mp4",
        duration: 305,
        fileSize: 2_500_000,
      },
      { durationInSeconds: true },
    );
    expect(webLongVideo.filename).toBe("video.mp4");
    expect(webLongVideo.durationMs).toBe(305_000);
    expect(isVideoDurationExceeded(webLongVideo.durationMs)).toBe(true);
    expect(formatMegabytes(webLongVideo.fileSizeBytes)).toBe("2,4");

    const payload = buildVideoCapturePayload({
      video: nativeVideo,
      note: "Sans coriandre",
      url: "https://www.instagram.com/reel/xyz/",
    });
    const parsedMeta = captureMetaSchema.parse(payload.meta);
    expect(parsedMeta.inputKind).toBe("video");
    expect(parsedMeta.intent).toBe("extract");
    expect(parsedMeta.files).toEqual([
      { ordinal: 0, role: "video", mimeType: "video/quicktime", filename: "screen.mov" },
    ]);
    expect(payload.files).toHaveLength(1);
    expect(payload.files[0]?.role).toBe("video");
  });
});
