import { File as ExpoFile } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";

export const MAX_IMAGE_LONG_EDGE_PX = 2048;
export const JPEG_COMPRESS_QUALITY = 0.88;
const MAX_FALLBACK_PASSTHROUGH_BYTES = 10 * 1024 * 1024;

export interface ImageUploadCandidate {
  readonly uri: string;
  readonly mimeType: string;
  readonly filename: string;
  readonly blob?: Blob;
}

export interface PreparedImageUpload {
  readonly uri: string;
  readonly mimeType: string;
  readonly filename: string;
  readonly width?: number;
  readonly height?: number;
  readonly blob?: Blob;
  readonly transcoded: boolean;
}

interface ManipulatedImageRefLike {
  readonly width: number;
  readonly height: number;
  saveAsync(options?: {
    readonly compress?: number;
    readonly format?: SaveFormat;
  }): Promise<{ readonly uri: string; readonly width: number; readonly height: number }>;
  release?: () => void;
}

interface ManipulatorContextLike {
  renderAsync(): Promise<ManipulatedImageRefLike>;
  release?: () => void;
}

export interface ImageManipulatorAdapter {
  manipulate(
    source: string,
    options?: { readonly maxWidth?: number; readonly maxHeight?: number },
  ): ManipulatorContextLike;
}

export interface PrepareImageOptions {
  readonly maxEdgePx?: number;
  readonly compress?: number;
  readonly manipulator?: ImageManipulatorAdapter;
  readonly getFileSizeBytes?: (uri: string) => number | null;
}

const SUPPORTED_PASSTHROUGH_MIMES: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

const normalizeMime = (mimeType: string): string =>
  mimeType.split(";")[0]?.trim().toLowerCase() ?? "";

const normalizeFileUri = (uri: string): string => {
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(uri)) return uri;
  return `file://${uri.startsWith("/") ? "" : "/"}${uri}`;
};

export const isHeicImage = (mimeType: string, filename: string): boolean => {
  const cleaned = normalizeMime(mimeType);
  if (cleaned === "image/heic" || cleaned === "image/heif") return true;
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  return ext === "heic" || ext === "heif";
};

export const toJpegFilename = (filename: string): string => {
  const trimmed = filename.trim();
  if (trimmed === "") return "photo.jpg";
  const lastDot = trimmed.lastIndexOf(".");
  if (lastDot <= 0) return `${trimmed}.jpg`.slice(0, 255);
  return `${trimmed.slice(0, lastDot)}.jpg`.slice(0, 255);
};

const readNativeFileSize = (uri: string): number | null => {
  try {
    const file = new ExpoFile(normalizeFileUri(uri));
    return typeof file.size === "number" && Number.isFinite(file.size) ? file.size : null;
  } catch {
    return null;
  }
};

/**
 * Normalizes any native image (including iPhone HEIC/HEIF and 48 MP camera shots) to an
 * EXIF-oriented, bounded JPEG before staging/uploading. Never upscales smaller images.
 * Falls back to the original file only for already-supported small JPEG/PNG/WebP inputs.
 */
export const prepareImageForUpload = async (
  input: ImageUploadCandidate,
  options: PrepareImageOptions = {},
): Promise<PreparedImageUpload> => {
  const cleanedMime = normalizeMime(input.mimeType);
  if (!cleanedMime.startsWith("image/") && !isHeicImage(input.mimeType, input.filename)) {
    return {
      uri: input.uri,
      mimeType: input.mimeType,
      filename: input.filename,
      ...(input.blob !== undefined ? { blob: input.blob } : {}),
      transcoded: false,
    };
  }

  const maxEdgePx = options.maxEdgePx ?? MAX_IMAGE_LONG_EDGE_PX;
  const compress = options.compress ?? JPEG_COMPRESS_QUALITY;
  const manipulator = options.manipulator ?? ImageManipulator;
  const getFileSizeBytes = options.getFileSizeBytes ?? readNativeFileSize;
  const normalizedUri = normalizeFileUri(input.uri);

  let context: ManipulatorContextLike | null = null;
  let rendered: ManipulatedImageRefLike | null = null;

  try {
    // Expo SDK 58 ImageManipulator applies EXIF orientation and downsamples during decode
    // without upscaling when maxWidth/maxHeight are passed.
    context = manipulator.manipulate(normalizedUri, {
      maxWidth: maxEdgePx,
      maxHeight: maxEdgePx,
    });
    rendered = await context.renderAsync();
    const saved = await rendered.saveAsync({
      format: SaveFormat.JPEG,
      compress,
    });

    return {
      uri: saved.uri,
      mimeType: "image/jpeg",
      filename: toJpegFilename(input.filename),
      width: saved.width,
      height: saved.height,
      transcoded: true,
    };
  } catch (error) {
    const canFallback =
      !isHeicImage(input.mimeType, input.filename) && SUPPORTED_PASSTHROUGH_MIMES.has(cleanedMime);
    if (canFallback) {
      const sizeBytes = getFileSizeBytes(normalizedUri);
      if (sizeBytes === null || sizeBytes <= MAX_FALLBACK_PASSTHROUGH_BYTES) {
        return {
          uri: input.uri,
          mimeType: cleanedMime === "image/jpg" ? "image/jpeg" : cleanedMime,
          filename: input.filename,
          ...(input.blob !== undefined ? { blob: input.blob } : {}),
          transcoded: false,
        };
      }
    }
    throw error;
  } finally {
    rendered?.release?.();
    context?.release?.();
  }
};
