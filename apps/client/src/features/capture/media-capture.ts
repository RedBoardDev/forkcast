import {
  CAPTURE_INPUT_KINDS,
  CAPTURE_INTENTS,
  type CaptureMetaInput,
} from "@forkcast/core/contracts";
import type { EnqueueFileInput } from "./outbox-logic";
import { extractHttpUrl } from "./share-parser";

export const MAX_CAPTURE_PAGES = 10;
export const MAX_VIDEO_DURATION_MS = 5 * 60 * 1000;

export type MediaCaptureKind = "image" | "video";

interface PickedAssetLike {
  readonly uri: string;
  readonly mimeType?: string | null;
  readonly fileName?: string | null;
  readonly duration?: number | null;
  readonly fileSize?: number | null;
  readonly width?: number;
  readonly height?: number;
  readonly file?: Blob;
}

export interface PickedMediaPage {
  readonly localId: string;
  readonly uri: string;
  readonly mimeType: string;
  readonly filename: string;
  readonly width?: number;
  readonly height?: number;
  readonly blob?: Blob;
}

export interface PickedVideoMedia {
  readonly uri: string;
  readonly mimeType: string;
  readonly filename: string;
  readonly durationMs: number | null;
  readonly fileSizeBytes: number | null;
  readonly blob?: Blob;
}

export const parseMediaCaptureKind = (raw: string | undefined): MediaCaptureKind =>
  raw === "video" ? "video" : "image";

const basenameOfUri = (uri: string): string | null => {
  if (uri.startsWith("blob:") || uri.startsWith("data:")) return null;
  const withoutQuery = uri.split("?")[0] ?? uri;
  const part = withoutQuery.split(/[\\/]/).pop()?.trim() ?? "";
  return part === "" ? null : part.slice(0, 255);
};

const extensionOf = (name: string): string => {
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) return "";
  return name.slice(dot + 1).toLowerCase();
};

const inferImageMimeType = (filename: string, rawMime: string | null | undefined): string => {
  const cleaned = rawMime?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (cleaned.startsWith("image/")) return cleaned;
  switch (extensionOf(filename)) {
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    case "heic":
      return "image/heic";
    case "heif":
      return "image/heif";
    default:
      return "image/jpeg";
  }
};

const inferVideoMimeType = (filename: string, rawMime: string | null | undefined): string => {
  const cleaned = rawMime?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (cleaned.startsWith("video/")) return cleaned;
  switch (extensionOf(filename)) {
    case "mov":
      return "video/quicktime";
    case "webm":
      return "video/webm";
    default:
      return "video/mp4";
  }
};

const defaultImageExt = (mimeType: string): string => {
  switch (mimeType) {
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "image/heic":
      return "heic";
    case "image/heif":
      return "heif";
    default:
      return "jpg";
  }
};

const defaultVideoExt = (mimeType: string): string => {
  switch (mimeType) {
    case "video/quicktime":
      return "mov";
    case "video/webm":
      return "webm";
    default:
      return "mp4";
  }
};

export const normalizePickedImage = (
  asset: PickedAssetLike,
  ordinal: number,
  localId: string,
): PickedMediaPage => {
  const rawName = asset.fileName?.trim() || basenameOfUri(asset.uri) || "";
  const mimeType = inferImageMimeType(rawName, asset.mimeType);
  const filename =
    rawName !== "" ? rawName.slice(0, 255) : `page-${ordinal + 1}.${defaultImageExt(mimeType)}`;

  return {
    localId,
    uri: asset.uri,
    mimeType,
    filename,
    ...(asset.width !== undefined && asset.width > 0 ? { width: asset.width } : {}),
    ...(asset.height !== undefined && asset.height > 0 ? { height: asset.height } : {}),
    ...(asset.file !== undefined ? { blob: asset.file } : {}),
  };
};

export const normalizePickedVideo = (
  asset: PickedAssetLike,
  options: { readonly durationInSeconds?: boolean } = {},
): PickedVideoMedia => {
  const rawName = asset.fileName?.trim() || basenameOfUri(asset.uri) || "";
  const mimeType = inferVideoMimeType(rawName, asset.mimeType);
  const filename = rawName !== "" ? rawName.slice(0, 255) : `video.${defaultVideoExt(mimeType)}`;

  let durationMs: number | null = null;
  if (typeof asset.duration === "number" && Number.isFinite(asset.duration) && asset.duration > 0) {
    durationMs = options.durationInSeconds
      ? Math.round(asset.duration * 1000)
      : Math.round(asset.duration);
  }

  const fileSizeBytes =
    typeof asset.fileSize === "number" && Number.isFinite(asset.fileSize) && asset.fileSize > 0
      ? Math.round(asset.fileSize)
      : null;

  return {
    uri: asset.uri,
    mimeType,
    filename,
    durationMs,
    fileSizeBytes,
    ...(asset.file !== undefined ? { blob: asset.file } : {}),
  };
};

export const appendMediaPages = (
  current: readonly PickedMediaPage[],
  incoming: readonly PickedMediaPage[],
  maxPages: number = MAX_CAPTURE_PAGES,
): { readonly pages: readonly PickedMediaPage[]; readonly truncatedCount: number } => {
  const remaining = Math.max(0, maxPages - current.length);
  const accepted = incoming.slice(0, remaining);
  return {
    pages: [...current, ...accepted],
    truncatedCount: Math.max(0, incoming.length - accepted.length),
  };
};

export const moveMediaPage = (
  pages: readonly PickedMediaPage[],
  localId: string,
  direction: "left" | "right",
): readonly PickedMediaPage[] => {
  const index = pages.findIndex((page) => page.localId === localId);
  if (index === -1) return pages;
  const target = direction === "left" ? index - 1 : index + 1;
  if (target < 0 || target >= pages.length) return pages;
  const next = [...pages];
  const current = next[index];
  const swapped = next[target];
  if (current === undefined || swapped === undefined) return pages;
  next[index] = swapped;
  next[target] = current;
  return next;
};

export const removeMediaPage = (
  pages: readonly PickedMediaPage[],
  localId: string,
): readonly PickedMediaPage[] => pages.filter((page) => page.localId !== localId);

export const isVideoDurationExceeded = (durationMs: number | null): boolean =>
  durationMs !== null && durationMs > MAX_VIDEO_DURATION_MS;

export const formatMediaDuration = (durationMs: number | null): string | null => {
  if (durationMs === null || durationMs <= 0) return null;
  const totalSec = Math.round(durationMs / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
};

export const formatMegabytes = (bytes: number | null): string | null => {
  if (bytes === null || bytes <= 0) return null;
  const mb = bytes / (1024 * 1024);
  return mb >= 10 ? String(Math.round(mb)) : mb.toFixed(1).replace(".", ",");
};

export const buildImageCapturePayload = (input: {
  readonly pages: readonly PickedMediaPage[];
  readonly note: string;
  readonly url?: string | undefined;
  readonly supersedesId?: string | undefined;
}): { readonly meta: CaptureMetaInput; readonly files: readonly EnqueueFileInput[] } => {
  const trimmedNote = input.note.trim();
  const validUrl = extractHttpUrl(input.url);
  const files: EnqueueFileInput[] = input.pages.slice(0, MAX_CAPTURE_PAGES).map((page) => ({
    uri: page.uri,
    mimeType: page.mimeType,
    filename: page.filename,
    role: "image",
    ...(page.blob !== undefined ? { blob: page.blob } : {}),
  }));

  const meta: CaptureMetaInput = {
    v: 1,
    inputKind: CAPTURE_INPUT_KINDS.IMAGE,
    intent: CAPTURE_INTENTS.EXTRACT,
    ...(trimmedNote !== "" ? { note: trimmedNote.slice(0, 10_000) } : {}),
    ...(validUrl !== null ? { url: validUrl.slice(0, 2048) } : {}),
    ...(input.supersedesId !== undefined ? { supersedesId: input.supersedesId } : {}),
    files: files.map((file, ordinal) => ({
      ordinal,
      role: "image",
      mimeType: file.mimeType,
      filename: file.filename,
    })),
  };

  return { meta, files };
};

export const buildVideoCapturePayload = (input: {
  readonly video: PickedVideoMedia;
  readonly note: string;
  readonly url?: string | undefined;
  readonly supersedesId?: string | undefined;
}): { readonly meta: CaptureMetaInput; readonly files: readonly EnqueueFileInput[] } => {
  const trimmedNote = input.note.trim();
  const validUrl = extractHttpUrl(input.url);
  const files: EnqueueFileInput[] = [
    {
      uri: input.video.uri,
      mimeType: input.video.mimeType,
      filename: input.video.filename,
      role: "video",
      ...(input.video.blob !== undefined ? { blob: input.video.blob } : {}),
    },
  ];

  const meta: CaptureMetaInput = {
    v: 1,
    inputKind: CAPTURE_INPUT_KINDS.VIDEO,
    intent: CAPTURE_INTENTS.EXTRACT,
    ...(trimmedNote !== "" ? { note: trimmedNote.slice(0, 10_000) } : {}),
    ...(validUrl !== null ? { url: validUrl.slice(0, 2048) } : {}),
    ...(input.supersedesId !== undefined ? { supersedesId: input.supersedesId } : {}),
    files: [
      {
        ordinal: 0,
        role: "video",
        mimeType: input.video.mimeType,
        filename: input.video.filename,
      },
    ],
  };

  return { meta, files };
};
