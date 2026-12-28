import sharp from "sharp";
import { thumbHashToRGBA } from "thumbhash";
import { describe, expect, it } from "vitest";
import { createImageProcessor } from "./image-processor";

describe("createImageProcessor", () => {
  const processor = createImageProcessor();

  it("applies EXIF orientation, strips EXIF/GPS metadata, caps long edge at 2048px, generates thumb/card variants, and produces a valid thumbhash", async () => {
    // 2600x1600 JPEG with EXIF Orientation=6 (90 deg CW -> becomes 1600x2600, then downscaled to <=2048px long edge) + fake camera/GPS EXIF tags.
    const rawWithExif = await sharp({
      create: {
        width: 2600,
        height: 1600,
        channels: 3,
        background: { r: 210, g: 95, b: 45 },
      },
    })
      .withExif({
        IFD0: {
          Make: "TestCam",
          Model: "SecretPhone",
        },
        IFD3: {
          GPSLatitudeRef: "N",
        },
      })
      .withMetadata({ orientation: 6 })
      .jpeg({ quality: 90 })
      .toBuffer();

    const rawMeta = await sharp(rawWithExif).metadata();
    expect(rawMeta.exif).toBeDefined();
    expect(rawMeta.orientation).toBe(6);

    const normalized = await processor.normalizeImage(rawWithExif);
    expect(normalized.mimeType).toBe("image/jpeg");
    expect(normalized.bytes).toBe(normalized.buffer.byteLength);
    // Orientation 6 swaps width/height so height is the long edge, capped at 2048.
    expect(normalized.height).toBe(2048);
    expect(normalized.width).toBeLessThanOrEqual(2048);
    expect(normalized.width).toBeLessThan(normalized.height);

    // Verify EXIF & orientation tags were completely stripped from the output bytes.
    const outMeta = await sharp(normalized.buffer).metadata();
    expect(outMeta.exif).toBeUndefined();
    expect(outMeta.icc).toBeUndefined();
    expect(outMeta.orientation).toBeUndefined();
    expect(outMeta.space).toBe("srgb");

    // Verify ThumbHash decodes cleanly back to RGBA pixels.
    expect(normalized.thumbhash.length).toBeGreaterThan(8);
    const decodedHash = thumbHashToRGBA(Buffer.from(normalized.thumbhash, "base64"));
    expect(decodedHash.w).toBeGreaterThan(0);
    expect(decodedHash.h).toBeGreaterThan(0);
    expect(decodedHash.rgba.length).toBe(decodedHash.w * decodedHash.h * 4);

    // Generate thumb (320px) and card (960px) variants.
    const variants = await processor.generateVariants(normalized.buffer);
    expect(variants).toHaveLength(2);

    const thumb = variants.find((v) => v.variant === "thumb");
    const card = variants.find((v) => v.variant === "card");
    expect(thumb).toBeDefined();
    expect(card).toBeDefined();
    expect(thumb?.mimeType).toBe("image/webp");
    expect(Math.max(thumb?.width ?? 0, thumb?.height ?? 0)).toBe(320);
    expect(card?.mimeType).toBe("image/webp");
    expect(Math.max(card?.width ?? 0, card?.height ?? 0)).toBe(960);
  });

  it("keeps compact PNGs crisp without upscaling", async () => {
    const smallPng = await sharp({
      create: {
        width: 400,
        height: 300,
        channels: 4,
        background: { r: 245, g: 245, b: 240, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const normalized = await processor.normalizeImage(smallPng);
    expect(normalized.mimeType).toBe("image/png");
    expect(normalized.width).toBe(400);
    expect(normalized.height).toBe(300);

    const variants = await processor.generateVariants(normalized.buffer);
    const card = variants.find((v) => v.variant === "card");
    // Must not upscale 400x300 up to 960.
    expect(card?.width).toBe(400);
    expect(card?.height).toBe(300);
  });

  it("rejects corrupt or empty image buffers cleanly", async () => {
    await expect(processor.normalizeImage(Buffer.alloc(0))).rejects.toThrow("empty");
    await expect(processor.normalizeImage(Buffer.from("not-an-image"))).rejects.toThrow(
      /Invalid or unreadable image/,
    );
  });

  it("preserves dark strokes on a transparent page when converting to JPEG", async () => {
    const page = await sharp({
      create: {
        width: 2200,
        height: 100,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite([
        { input: { create: { width: 60, height: 10, channels: 3, background: "black" } } },
      ])
      .png()
      .toBuffer();

    const result = await processor.normalizeImage(page);
    expect(result.mimeType).toBe("image/jpeg");
    const { channels } = await sharp(result.buffer).stats();
    expect(channels[0]?.min).toBeLessThan(20);
    expect(channels[0]?.mean).toBeGreaterThan(240);
  });

  it("rejects unsupported image containers even if the decoder accepts them", async () => {
    const tiff = await sharp({
      create: { width: 10, height: 10, channels: 3, background: "white" },
    })
      .tiff()
      .toBuffer();
    await expect(processor.normalizeImage(tiff)).rejects.toMatchObject({
      status: 422,
      code: "UNSUPPORTED_FILE",
      message: "Unsupported image format",
    });
  });
});
