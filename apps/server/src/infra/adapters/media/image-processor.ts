import { ASSET_VARIANTS, ERROR_CODES } from "@forkcast/core/contracts";
import sharp, { type Metadata, type SharpOptions } from "sharp";
import { rgbaToThumbHash } from "thumbhash";
import { AppError } from "../../../kit/errors/app-error";
import type { GeneratedImageVariant, ImageProcessorPort, NormalizedImage } from "./port";

const MAX_INPUT_PIXELS = 40_000_000;
const MAX_LONG_EDGE_PX = 2048;
const SMALL_PNG_MAX_BYTES = 1_500_000;
const THUMBHASH_MAX_DIM = 100;
const VARIANT_TRANSFORM_REV = 1;

const VARIANT_SPECS = [
  { variant: ASSET_VARIANTS.THUMB, maxPx: 320, quality: 80 },
  { variant: ASSET_VARIANTS.CARD, maxPx: 960, quality: 84 },
] as const;

const SHARP_INPUT_OPTIONS: SharpOptions = {
  limitInputPixels: MAX_INPUT_PIXELS,
  pages: 1,
  failOn: "error",
};

let sharpConfigured = false;

const configureSharpBounds = (): void => {
  if (sharpConfigured) return;
  sharp.cache({ memory: 64, files: 10, items: 50 });
  sharp.concurrency(2);
  sharpConfigured = true;
};

const unreadableImage = (message: string, cause?: unknown): AppError =>
  new AppError({
    code: ERROR_CODES.UNSUPPORTED_FILE,
    status: 422,
    message,
    cause,
  });

const computeThumbHashBase64 = async (imageBuffer: Buffer): Promise<string> => {
  const { data, info } = await sharp(imageBuffer, SHARP_INPUT_OPTIONS)
    .resize({
      width: THUMBHASH_MAX_DIM,
      height: THUMBHASH_MAX_DIM,
      fit: "inside",
      withoutEnlargement: true,
    })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const hash = rgbaToThumbHash(info.width, info.height, data);
  return Buffer.from(hash).toString("base64");
};

export const createImageProcessor = (): ImageProcessorPort => {
  configureSharpBounds();

  return {
    async normalizeImage(input: Buffer): Promise<NormalizedImage> {
      if (input.byteLength === 0) {
        throw unreadableImage("Image file is empty");
      }

      let meta: Metadata;
      try {
        meta = await sharp(input, SHARP_INPUT_OPTIONS).metadata();
      } catch (error) {
        throw unreadableImage("Invalid or unreadable image", error);
      }

      if (!["jpeg", "png", "webp", "heif"].includes(meta.format)) {
        throw unreadableImage("Unsupported image format");
      }

      if (
        meta.width === undefined ||
        meta.height === undefined ||
        meta.width <= 0 ||
        meta.height <= 0
      ) {
        throw unreadableImage("Image has invalid dimensions");
      }
      if (meta.width * meta.height > MAX_INPUT_PIXELS) {
        throw unreadableImage("Image exceeds maximum allowed pixel count (40 MP)");
      }

      try {
        // .rotate() applies EXIF orientation; omitting .keepMetadata() strips all EXIF/GPS/IPTC/XMP.
        const base = sharp(input, SHARP_INPUT_OPTIONS).rotate().toColorspace("srgb").resize({
          width: MAX_LONG_EDGE_PX,
          height: MAX_LONG_EDGE_PX,
          fit: "inside",
          withoutEnlargement: true,
        });

        const keepSmallPng =
          meta.format === "png" &&
          meta.width <= MAX_LONG_EDGE_PX &&
          meta.height <= MAX_LONG_EDGE_PX;

        const png = keepSmallPng
          ? await base.clone().png({ compressionLevel: 8 }).toBuffer({ resolveWithObject: true })
          : null;
        // Dropping alpha can turn dark handwriting on transparent paper into a black JPEG.
        const { data: buffer, info } =
          png !== null && png.data.byteLength <= SMALL_PNG_MAX_BYTES
            ? png
            : await base
                .flatten({ background: "white" })
                .jpeg({ quality: 88, mozjpeg: true })
                .toBuffer({ resolveWithObject: true });

        const thumbhash = await computeThumbHashBase64(buffer);

        return {
          buffer,
          mimeType: info.format === "png" ? "image/png" : "image/jpeg",
          bytes: buffer.byteLength,
          width: info.width,
          height: info.height,
          thumbhash,
        };
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw unreadableImage("Failed to normalize image", error);
      }
    },

    async generateVariants(normalizedBuffer: Buffer): Promise<readonly GeneratedImageVariant[]> {
      try {
        const results: GeneratedImageVariant[] = [];
        for (const spec of VARIANT_SPECS) {
          const out = await sharp(normalizedBuffer, SHARP_INPUT_OPTIONS)
            .resize({
              width: spec.maxPx,
              height: spec.maxPx,
              fit: "inside",
              withoutEnlargement: true,
            })
            .webp({ quality: spec.quality })
            .toBuffer({ resolveWithObject: true });

          results.push({
            variant: spec.variant,
            transformRev: VARIANT_TRANSFORM_REV,
            buffer: out.data,
            mimeType: "image/webp",
            bytes: out.data.byteLength,
            width: out.info.width,
            height: out.info.height,
          });
        }
        return results;
      } catch (error) {
        throw unreadableImage("Failed to generate image variants", error);
      }
    },
  };
};
