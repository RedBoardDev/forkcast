import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
export const MAX_IMAGE_LONG_EDGE_PX = 2048;
export const JPEG_COMPRESS_QUALITY = 0.88;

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

export interface PrepareImageOptions {
  readonly maxEdgePx?: number;
  readonly compress?: number;
}

export const isHeicImage = (mimeType: string, filename: string): boolean => {
  const cleaned = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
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

export const prepareImageForUpload = async (
  input: ImageUploadCandidate,
  options: PrepareImageOptions = {},
): Promise<PreparedImageUpload> => {
  if (!isHeicImage(input.mimeType, input.filename)) return { ...input, transcoded: false };
  const bound = options.maxEdgePx ?? MAX_IMAGE_LONG_EDGE_PX;
  const temp = input.blob ? URL.createObjectURL(input.blob) : null;
  let context: ReturnType<typeof ImageManipulator.manipulate> | undefined;
  try {
    context = ImageManipulator.manipulate(temp ?? input.uri, {
      maxWidth: bound,
      maxHeight: bound,
    });
    const rendered = await context.renderAsync();
    try {
      const saved = await rendered.saveAsync({
        format: SaveFormat.JPEG,
        compress: options.compress ?? JPEG_COMPRESS_QUALITY,
      });
      try {
        const blob = await (await fetch(saved.uri)).blob();
        return {
          uri: input.uri,
          blob,
          mimeType: "image/jpeg",
          filename: toJpegFilename(input.filename),
          transcoded: true,
          width: saved.width,
          height: saved.height,
        };
      } finally {
        URL.revokeObjectURL(saved.uri);
      }
    } finally {
      rendered.release();
    }
  } finally {
    context?.release();
    if (temp) URL.revokeObjectURL(temp);
  }
};
