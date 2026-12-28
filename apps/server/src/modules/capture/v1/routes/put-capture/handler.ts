import type { Multipart } from "@fastify/multipart";
import {
  CAPTURE_INPUT_KINDS,
  type CaptureMeta,
  captureMetaSchema,
  ERROR_CODES,
  EVIDENCE_KINDS,
  type putCapture,
} from "@forkcast/core/contracts";
import type { AppDeps } from "../../../../../app/deps";
import { AppError } from "../../../../../kit/errors/app-error";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { isUploadMedia, MEDIA_LIMITS, type UploadMediaKind } from "../../domain/media-policy";
import { toCaptureSummary } from "../../shared/capture-view";
import {
  createCaptureAndEnqueue,
  findExistingCaptureSummary,
  type UploadedCaptureFile,
} from "./db-access";

const MAX_META_BYTES = 256 * 1024;

const normalizeMime = (rawMime: string): string => {
  const mime = rawMime.toLowerCase().split(";")[0]?.trim() ?? "";
  switch (mime) {
    case "audio/m4a":
    case "audio/x-m4a":
      return "audio/mp4";
    case "audio/mp3":
      return "audio/mpeg";
    case "audio/x-wav":
      return "audio/wav";
    case "image/heif":
      return "image/heic";
    case "image/jpg":
      return "image/jpeg";
    default:
      return mime;
  }
};

const matchesWebm = (header: Buffer): boolean =>
  header.length >= 4 && header.readUInt32BE(0) === 0x1a45dfa3;

const matchesHeif = (header: Buffer): boolean =>
  header.toString("latin1", 4, 8) === "ftyp" &&
  /^(?:hei[cfmsx]|mif1|msf1|hev[csx])$/.test(header.toString("latin1", 8, 12));

const matchesMp4 = (header: Buffer): boolean =>
  !matchesHeif(header) && /^(?:ftyp|moov|mdat|wide|free)$/.test(header.toString("latin1", 4, 8));

const matchesRiff = (header: Buffer, format: string): boolean =>
  header.toString("latin1", 0, 4) === "RIFF" && header.toString("latin1", 8, 12) === format;

const matchesMp3OrAac = (header: Buffer): boolean =>
  header.toString("latin1", 0, 3) === "ID3" ||
  (header.length >= 3 && header[0] === 0xff && ((header[1] ?? 0) & 0xe0) === 0xe0);

const MEDIA_FORMATS = new Map<
  string,
  {
    readonly kind: UploadMediaKind;
    readonly matches: (header: Buffer) => boolean;
  }
>([
  [
    "image/jpeg",
    { kind: EVIDENCE_KINDS.IMAGE, matches: (h) => h.toString("hex", 0, 3) === "ffd8ff" },
  ],
  [
    "image/png",
    { kind: EVIDENCE_KINDS.IMAGE, matches: (h) => h.toString("hex", 0, 8) === "89504e470d0a1a0a" },
  ],
  ["image/webp", { kind: EVIDENCE_KINDS.IMAGE, matches: (h) => matchesRiff(h, "WEBP") }],
  ["image/heic", { kind: EVIDENCE_KINDS.IMAGE, matches: matchesHeif }],
  ["audio/mp4", { kind: EVIDENCE_KINDS.AUDIO, matches: matchesMp4 }],
  ["audio/mpeg", { kind: EVIDENCE_KINDS.AUDIO, matches: matchesMp3OrAac }],
  ["audio/aac", { kind: EVIDENCE_KINDS.AUDIO, matches: matchesMp3OrAac }],
  ["audio/wav", { kind: EVIDENCE_KINDS.AUDIO, matches: (h) => matchesRiff(h, "WAVE") }],
  ["audio/webm", { kind: EVIDENCE_KINDS.AUDIO, matches: matchesWebm }],
  [
    "audio/ogg",
    { kind: EVIDENCE_KINDS.AUDIO, matches: (h) => h.toString("latin1", 0, 4) === "OggS" },
  ],
  [
    "audio/flac",
    { kind: EVIDENCE_KINDS.AUDIO, matches: (h) => h.toString("latin1", 0, 4) === "fLaC" },
  ],
  ["video/mp4", { kind: EVIDENCE_KINDS.VIDEO, matches: matchesMp4 }],
  ["video/quicktime", { kind: EVIDENCE_KINDS.VIDEO, matches: matchesMp4 }],
  ["video/webm", { kind: EVIDENCE_KINDS.VIDEO, matches: matchesWebm }],
]);

const metaTooLarge = () =>
  new AppError({
    code: ERROR_CODES.CAPTURE_TOO_LARGE,
    status: 413,
    message: "Capture meta field exceeds 256 KiB limit",
  });

const readMeta = async (part: Multipart): Promise<CaptureMeta> => {
  let payload: unknown;
  if (part.type === "field") {
    if (part.valueTruncated) throw metaTooLarge();
    payload = part.value;
  } else {
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of part.file) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > MAX_META_BYTES) throw metaTooLarge();
      chunks.push(buf);
    }
    if (part.file.truncated) throw metaTooLarge();
    payload = Buffer.concat(chunks).toString("utf8");
  }
  if (typeof payload === "string") {
    if (Buffer.byteLength(payload) > MAX_META_BYTES) throw metaTooLarge();
    try {
      payload = JSON.parse(payload);
    } catch {
      throw new AppError({
        code: ERROR_CODES.VALIDATION,
        status: 400,
        message: "Multipart 'meta' field is not valid JSON",
      });
    }
  }
  const parsed = captureMetaSchema.safeParse(payload);
  if (!parsed.success) {
    throw new AppError({
      code: ERROR_CODES.VALIDATION,
      status: 400,
      message: "Invalid capture metadata",
      details: { issues: parsed.error.issues },
    });
  }
  return parsed.data;
};

const validateMetaPayload = (meta: CaptureMeta, files: readonly UploadedCaptureFile[]): void => {
  if (
    meta.files !== undefined &&
    (meta.files.length !== files.length ||
      meta.files.some(
        (descriptor, index) =>
          descriptor.ordinal !== index ||
          (descriptor.mimeType !== undefined &&
            normalizeMime(descriptor.mimeType) !== files[index]?.mimeType),
      ))
  ) {
    throw new AppError({
      code: ERROR_CODES.VALIDATION,
      status: 400,
      message: "File count, order and MIME types must match capture metadata",
    });
  }
  if (
    meta.inputKind === CAPTURE_INPUT_KINDS.URL &&
    meta.url === undefined &&
    meta.supersedesId === undefined
  ) {
    throw new AppError({
      code: ERROR_CODES.VALIDATION,
      status: 400,
      message: "url is required when inputKind is 'url'",
    });
  }
  if (
    (meta.inputKind === CAPTURE_INPUT_KINDS.TEXT ||
      meta.inputKind === CAPTURE_INPUT_KINDS.PROMPT) &&
    (meta.text === undefined || meta.text.trim() === "") &&
    (meta.note === undefined || meta.note.trim() === "")
  ) {
    throw new AppError({
      code: ERROR_CODES.VALIDATION,
      status: 400,
      message: `text or note is required when inputKind is '${meta.inputKind}'`,
    });
  }
  if (isUploadMedia(meta.inputKind) && !files.some((file) => file.kind === meta.inputKind)) {
    throw new AppError({
      code: ERROR_CODES.VALIDATION,
      status: 400,
      message: `At least one matching media file is required when inputKind is '${meta.inputKind}'`,
    });
  }
};

export const putCaptureHandler =
  (deps: AppDeps): RouteHandler<typeof putCapture> =>
  async (request) => {
    const captureId = request.params.id;

    // Fast idempotent replay check before streaming any files to disk.
    const existing = await findExistingCaptureSummary(deps.db, captureId);
    if (existing !== null) {
      return { status: 200, body: toCaptureSummary(existing) };
    }

    if (!request.isMultipart()) {
      throw new AppError({
        code: ERROR_CODES.VALIDATION,
        status: 400,
        message: "PUT /v1/captures/:id requires multipart/form-data",
      });
    }

    const maxTotalBytes = deps.config.maxUploadMb * 1024 * 1024;
    let totalUploadedBytes = 0;
    const counts = { image: 0, audio: 0, video: 0 };
    let meta: CaptureMeta | undefined;
    await using staged = new AsyncDisposableStack();
    const uploadedFiles: UploadedCaptureFile[] = [];

    for await (const part of request.parts()) {
      if (part.fieldname === "meta") {
        if (meta !== undefined) {
          if (part.type === "file") part.file.resume();
          throw new AppError({
            code: ERROR_CODES.VALIDATION,
            status: 400,
            message: "Only one multipart 'meta' field is allowed",
          });
        }
        meta = await readMeta(part);
        continue;
      }
      if (part.type === "field") continue;

      const mimeType = normalizeMime(part.mimetype);
      const format = MEDIA_FORMATS.get(mimeType);
      if (format === undefined) {
        part.file.resume();
        throw new AppError({
          code: ERROR_CODES.UNSUPPORTED_FILE,
          status: 422,
          message: `Unsupported media MIME type: ${part.mimetype}`,
        });
      }

      const { kind } = format;
      if (counts[kind] >= MEDIA_LIMITS[kind]) {
        part.file.resume();
        throw new AppError({
          code: ERROR_CODES.CAPTURE_TOO_LARGE,
          status: 413,
          message: `Too many ${kind} files (maximum ${MEDIA_LIMITS[kind]} per capture)`,
        });
      }

      const remainingBytes = maxTotalBytes - totalUploadedBytes;
      if (remainingBytes <= 0) {
        part.file.resume();
        throw new AppError({
          code: ERROR_CODES.CAPTURE_TOO_LARGE,
          status: 413,
          message: `Total capture upload exceeds maximum allowed size (${maxTotalBytes} bytes)`,
        });
      }

      const blob = staged.use(await deps.storage.stageStream(part.file, remainingBytes));
      if (part.file.truncated) {
        throw new AppError({
          code: ERROR_CODES.CAPTURE_TOO_LARGE,
          status: 413,
          message: "Uploaded file exceeds the configured size limit",
        });
      }
      totalUploadedBytes += blob.bytes;
      if (!format.matches(blob.header)) {
        throw new AppError({
          code: ERROR_CODES.UNSUPPORTED_FILE,
          status: 422,
          message: `Uploaded file content does not match declared ${kind} format`,
        });
      }

      counts[kind] += 1;
      const ordinal = uploadedFiles.length;
      uploadedFiles.push({
        ordinal,
        role: part.fieldname.slice(0, 64) || kind,
        kind,
        mimeType,
        filename: part.filename ? part.filename.slice(0, 255) : null,
        blob,
      });
    }

    if (meta === undefined) {
      throw new AppError({
        code: ERROR_CODES.VALIDATION,
        status: 400,
        message: "Missing required multipart 'meta' JSON field",
      });
    }

    validateMetaPayload(meta, uploadedFiles);
    const descriptors = meta.files;
    const filesWithRoles: UploadedCaptureFile[] = uploadedFiles.map((file, index) => {
      const descriptor = descriptors?.[index];
      return {
        ...file,
        role: descriptor?.role ?? file.role,
        filename: descriptor?.filename ?? file.filename,
      };
    });

    const result = await createCaptureAndEnqueue(deps.db, {
      id: captureId,
      meta,
      files: filesWithRoles,
      captureQueue: deps.captureQueue,
    });

    return {
      status: result.created ? 202 : 200,
      body: toCaptureSummary(result.row),
    };
  };
