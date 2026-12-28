import { SaveFormat } from "expo-image-manipulator";
import {
  type ImageManipulatorAdapter,
  isHeicImage,
  JPEG_COMPRESS_QUALITY,
  MAX_IMAGE_LONG_EDGE_PX,
  prepareImageForUpload,
  toJpegFilename,
} from "./image-transcode";

describe("image-transcode", () => {
  it("transcodes HEIC and high-res camera photos to bounded EXIF-oriented JPEG and releases native handles", async () => {
    const calls: {
      source: string;
      options: { maxWidth?: number; maxHeight?: number } | undefined;
      saveOptions: { compress?: number; format?: SaveFormat } | undefined;
      releasedContext: boolean;
      releasedRef: boolean;
    } = {
      source: "",
      options: undefined,
      saveOptions: undefined,
      releasedContext: false,
      releasedRef: false,
    };

    const fakeManipulator: ImageManipulatorAdapter = {
      manipulate: (source, options) => {
        calls.source = source;
        calls.options = options;
        return {
          renderAsync: async () => ({
            width: 1536,
            height: 2048,
            saveAsync: async (saveOptions) => {
              calls.saveOptions = saveOptions;
              return {
                uri: "file:///cache/oriented.jpg",
                width: 1536,
                height: 2048,
              };
            },
            release: () => {
              calls.releasedRef = true;
            },
          }),
          release: () => {
            calls.releasedContext = true;
          },
        };
      },
    };

    const prepared = await prepareImageForUpload(
      {
        uri: "/var/mobile/IMG_48MP.HEIC",
        mimeType: "image/heic",
        filename: "IMG_48MP.HEIC",
      },
      { manipulator: fakeManipulator },
    );

    expect(calls.source).toBe("file:///var/mobile/IMG_48MP.HEIC");
    expect(calls.options).toEqual({
      maxWidth: MAX_IMAGE_LONG_EDGE_PX,
      maxHeight: MAX_IMAGE_LONG_EDGE_PX,
    });
    expect(calls.saveOptions).toEqual({
      format: SaveFormat.JPEG,
      compress: JPEG_COMPRESS_QUALITY,
    });
    expect(calls.releasedContext).toBe(true);
    expect(calls.releasedRef).toBe(true);
    expect(prepared).toEqual({
      uri: "file:///cache/oriented.jpg",
      mimeType: "image/jpeg",
      filename: "IMG_48MP.jpg",
      width: 1536,
      height: 2048,
      transcoded: true,
    });
  });

  it("falls back gracefully on already-supported small JPEG/PNG when manipulation fails", async () => {
    const failingManipulator: ImageManipulatorAdapter = {
      manipulate: () => ({
        renderAsync: async () => {
          throw new Error("Transient image decoder failure");
        },
      }),
    };

    const jpegFallback = await prepareImageForUpload(
      {
        uri: "file:///tmp/small.jpg",
        mimeType: "image/jpeg",
        filename: "small.jpg",
      },
      { manipulator: failingManipulator, getFileSizeBytes: () => 450_000 },
    );

    expect(jpegFallback).toEqual({
      uri: "file:///tmp/small.jpg",
      mimeType: "image/jpeg",
      filename: "small.jpg",
      transcoded: false,
    });

    const pngFallback = await prepareImageForUpload(
      {
        uri: "file:///tmp/page.png",
        mimeType: "image/png",
        filename: "page.png",
      },
      { manipulator: failingManipulator, getFileSizeBytes: () => 800_000 },
    );
    expect(pngFallback.transcoded).toBe(false);
    expect(pngFallback.mimeType).toBe("image/png");
  });

  it("rejects HEIC or oversize JPEG when manipulation fails instead of uploading unsupported bytes", async () => {
    const failingManipulator: ImageManipulatorAdapter = {
      manipulate: () => ({
        renderAsync: async () => {
          throw new Error("Decode failed");
        },
      }),
    };

    await expect(
      prepareImageForUpload(
        {
          uri: "file:///tmp/photo.heic",
          mimeType: "image/heic",
          filename: "photo.heic",
        },
        { manipulator: failingManipulator },
      ),
    ).rejects.toThrow("Decode failed");

    await expect(
      prepareImageForUpload(
        {
          uri: "file:///tmp/huge.jpg",
          mimeType: "image/jpeg",
          filename: "huge.jpg",
        },
        { manipulator: failingManipulator, getFileSizeBytes: () => 18 * 1024 * 1024 },
      ),
    ).rejects.toThrow("Decode failed");
  });

  it("passes non-image files through untouched and normalizes JPEG filenames", async () => {
    const video = await prepareImageForUpload({
      uri: "file:///tmp/clip.mp4",
      mimeType: "video/mp4",
      filename: "clip.mp4",
    });
    expect(video.transcoded).toBe(false);
    expect(video.mimeType).toBe("video/mp4");

    expect(isHeicImage("image/heic", "a.jpg")).toBe(true);
    expect(isHeicImage("application/octet-stream", "IMG_1.HEIF")).toBe(true);
    expect(isHeicImage("image/jpeg", "IMG_1.jpg")).toBe(false);
    expect(toJpegFilename("IMG_001.HEIC")).toBe("IMG_001.jpg");
    expect(toJpegFilename("photo")).toBe("photo.jpg");
    expect(toJpegFilename("   ")).toBe("photo.jpg");
  });
});
