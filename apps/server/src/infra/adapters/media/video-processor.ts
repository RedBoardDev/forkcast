import { execFile } from "node:child_process";
import { chmod, mkdtemp, open, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import type { MediaConfig } from "../../config/env";
import type {
  ExtractedAudioTrack,
  ExtractedVideoFrame,
  VideoAvailability,
  VideoProcessInput,
  VideoProcessorPort,
  VideoProcessResult,
} from "./port";
import { MAX_KEYFRAMES } from "./port";

const execFileAsync = promisify(execFile);

const MAX_VIDEO_DURATION_SEC = 300; // 5 minutes
const MAX_VIDEO_STREAMS = 16;
const MAX_VIDEO_DIM = 7680;
const MAX_VIDEO_PIXELS = 33_177_600; // 8K UHD
const SCAN_FPS = 2;
const SCAN_MAX_FRAMES = 600;
const SCAN_MAX_DIM = 320;
const MIN_KEYFRAMES = 6;
const GLOBAL_DIFF_THRESHOLD = 12;
const TILE_DIFF_THRESHOLD = 18;
const TEXT_CHANGE_MIN_SPACING_MS = 500;
const MAX_AUDIO_BYTES = 24 * 1024 * 1024;
const STDERR_MAX_BUFFER = 512 * 1024;
const PROBE_TIMEOUT_MS = 15_000;
const SCAN_TIMEOUT_MS = 60_000;
const EXTRACT_TIMEOUT_MS = 45_000;
const FRAME_TIMEOUT_MS = 15_000;

const INPUT_OPTIONS = [
  "-protocol_whitelist",
  "file",
  "-format_whitelist",
  "mov,matroska,webm",
  "-threads",
  "2",
  "-max_pixels",
  String(MAX_VIDEO_PIXELS),
];

const FFMPEG_OPTIONS = [
  "-nostdin",
  "-hide_banner",
  "-loglevel",
  "error",
  "-filter_threads",
  "1",
  ...INPUT_OPTIONS,
];

export interface ScannedFrameMetric {
  readonly index: number;
  readonly timeMs: number;
  readonly globalDiff: number;
  readonly maxTileDiff: number;
  readonly sharpness: number;
  readonly fingerprint: Uint8Array;
}

interface ProbeStream {
  readonly codec_type?: unknown;
  readonly width?: unknown;
  readonly height?: unknown;
  readonly duration?: unknown;
  readonly disposition?: { readonly attached_pic?: number };
  readonly side_data_list?: readonly { readonly rotation?: number }[];
}

interface ProbeOutput {
  readonly streams?: unknown;
  readonly format?: {
    readonly duration?: unknown;
  };
}

interface VideoMetadata {
  readonly durationSec: number | null;
  readonly width: number;
  readonly height: number;
  readonly hasAudio: boolean;
}

const runBinary = async (
  binaryPath: string,
  args: readonly string[],
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<{ readonly stdout: string; readonly stderr: string }> => {
  signal?.throwIfAborted();
  const result = await execFileAsync(binaryPath, [...args], {
    timeout: timeoutMs,
    killSignal: "SIGKILL",
    maxBuffer: STDERR_MAX_BUFFER,
    signal,
    encoding: "utf8",
  });
  return { stdout: result.stdout, stderr: result.stderr };
};

const toPositiveNumber = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
};

const parseProbeOutput = (raw: string): VideoMetadata | { readonly error: string } => {
  let parsed: ProbeOutput;
  try {
    parsed = JSON.parse(raw) as ProbeOutput;
  } catch {
    return { error: "Could not parse video metadata" };
  }

  const streams = Array.isArray(parsed.streams) ? (parsed.streams as ProbeStream[]) : [];
  if (streams.length === 0) return { error: "Media file contains no streams" };
  if (streams.length > MAX_VIDEO_STREAMS) {
    return { error: `Video contains too many streams (max ${MAX_VIDEO_STREAMS})` };
  }

  const videoStream = streams.find(
    (s) => s.codec_type === "video" && s.disposition?.attached_pic !== 1,
  );
  if (videoStream === undefined) return { error: "File contains no video stream" };

  const width = toPositiveNumber(videoStream.width);
  const height = toPositiveNumber(videoStream.height);
  if (width === null || height === null) return { error: "Video has invalid dimensions" };
  if (width > MAX_VIDEO_DIM || height > MAX_VIDEO_DIM || width * height > MAX_VIDEO_PIXELS) {
    return { error: "Video dimensions exceed safety limits" };
  }

  const audioStream = streams.find((s) => s.codec_type === "audio");
  const durationSec = Math.max(
    toPositiveNumber(parsed.format?.duration) ?? 0,
    toPositiveNumber(videoStream.duration) ?? 0,
    toPositiveNumber(audioStream?.duration) ?? 0,
  );
  // ffmpeg auto-rotates phone videos before filtering, while ffprobe reports coded dimensions.
  const rotation =
    videoStream.side_data_list?.find((item) => item.rotation !== undefined)?.rotation ?? 0;
  const swap = Math.abs(rotation) % 180 === 90;

  return {
    durationSec: durationSec > 0 ? durationSec : null,
    width: swap ? height : width,
    height: swap ? width : height,
    hasAudio: audioStream !== undefined,
  };
};

// Streaming WebM recordings can lack a container duration. Read packet timestamps without decoding.
const measureStreamDuration = async (
  ffmpegPath: string,
  input: VideoProcessInput,
): Promise<number | null> => {
  const { stdout } = await runBinary(
    ffmpegPath,
    [
      ...FFMPEG_OPTIONS,
      "-i",
      input.inputPath,
      "-map",
      "0:V:0",
      "-map",
      "0:a:0?",
      "-c",
      "copy",
      "-f",
      "null",
      "-progress",
      "pipe:1",
      "-",
    ],
    PROBE_TIMEOUT_MS,
    input.signal,
  );
  const last = [...stdout.matchAll(/^out_time_us=(\d+)$/gm)].at(-1);
  const microseconds = toPositiveNumber(last?.[1]);
  return microseconds === null ? null : microseconds / 1_000_000;
};

const computeScanDimensions = (
  width: number,
  height: number,
): { readonly scanW: number; readonly scanH: number } => {
  const scale = Math.min(1, SCAN_MAX_DIM / Math.max(width, height));
  const rawW = Math.max(16, Math.round(width * scale));
  const rawH = Math.max(16, Math.round(height * scale));
  // Ensure even dimensions for ffmpeg scale filters.
  const scanW = rawW - (rawW % 2);
  const scanH = rawH - (rawH % 2);
  return { scanW: Math.max(16, scanW), scanH: Math.max(16, scanH) };
};

/** Computes an 8x8 grayscale brightness fingerprint (64 bytes) for visual deduplication. */
const computeFingerprint = (frame: Uint8Array, width: number, height: number): Uint8Array => {
  const fp = new Uint8Array(64);
  for (let gy = 0; gy < 8; gy += 1) {
    const y0 = Math.floor((gy * height) / 8);
    const y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * height) / 8));
    for (let gx = 0; gx < 8; gx += 1) {
      const x0 = Math.floor((gx * width) / 8);
      const x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * width) / 8));
      let sum = 0;
      let count = 0;
      for (let y = y0; y < y1; y += 1) {
        const row = y * width;
        for (let x = x0; x < x1; x += 1) {
          sum += frame[row + x] ?? 0;
          count += 1;
        }
      }
      fp[gy * 8 + gx] = count > 0 ? Math.round(sum / count) : 0;
    }
  }
  return fp;
};

const fingerprintDistance = (a: Uint8Array, b: Uint8Array): number => {
  let sum = 0;
  for (let i = 0; i < 64; i += 1) {
    sum += Math.abs((a[i] ?? 0) - (b[i] ?? 0));
  }
  return sum / 64;
};

const computeSharpness = (frame: Uint8Array, width: number, height: number): number => {
  let sum = 0;
  let count = 0;
  for (let y = 0; y < height - 1; y += 2) {
    const row = y * width;
    const nextRow = (y + 1) * width;
    for (let x = 0; x < width - 1; x += 2) {
      const p = frame[row + x] ?? 0;
      const dx = Math.abs((frame[row + x + 1] ?? 0) - p);
      const dy = Math.abs((frame[nextRow + x] ?? 0) - p);
      sum += dx + dy;
      count += 1;
    }
  }
  return count > 0 ? sum / count : 0;
};

const computeFrameDiffs = (
  prev: Uint8Array,
  curr: Uint8Array,
  width: number,
  height: number,
): { readonly globalDiff: number; readonly maxTileDiff: number } => {
  const totalPixels = width * height;
  let globalSum = 0;
  for (let i = 0; i < totalPixels; i += 1) {
    globalSum += Math.abs((curr[i] ?? 0) - (prev[i] ?? 0));
  }
  const globalDiff = totalPixels > 0 ? globalSum / totalPixels : 0;

  // 8x6 tile grid: catches localized burned-in text overlay changes (e.g. "10 g" -> "100 g")
  // even when the background countertop is completely static.
  const cols = Math.min(8, Math.max(2, Math.floor(width / 16)));
  const rows = Math.min(6, Math.max(2, Math.floor(height / 16)));
  let maxTileDiff = 0;

  for (let ty = 0; ty < rows; ty += 1) {
    const y0 = Math.floor((ty * height) / rows);
    const y1 = Math.max(y0 + 1, Math.floor(((ty + 1) * height) / rows));
    for (let tx = 0; tx < cols; tx += 1) {
      const x0 = Math.floor((tx * width) / cols);
      const x1 = Math.max(x0 + 1, Math.floor(((tx + 1) * width) / cols));
      let tileDiffSum = 0;
      let tileEdgeDiffSum = 0;
      let count = 0;
      for (let y = y0; y < y1; y += 1) {
        const rowOffset = y * width;
        for (let x = x0; x < x1; x += 1) {
          const idx = rowOffset + x;
          const c = curr[idx] ?? 0;
          const p = prev[idx] ?? 0;
          tileDiffSum += Math.abs(c - p);
          if (x + 1 < x1) {
            const currEdge = Math.abs((curr[idx + 1] ?? 0) - c);
            const prevEdge = Math.abs((prev[idx + 1] ?? 0) - p);
            tileEdgeDiffSum += Math.abs(currEdge - prevEdge);
          }
          count += 1;
        }
      }
      if (count > 0) {
        const combinedTileScore = tileDiffSum / count + (tileEdgeDiffSum / count) * 0.75;
        if (combinedTileScore > maxTileDiff) maxTileDiff = combinedTileScore;
      }
    }
  }

  return { globalDiff, maxTileDiff };
};

const sharpestInWindow = (
  metrics: readonly ScannedFrameMetric[],
  centerMs: number,
  halfWindowMs: number,
): ScannedFrameMetric | undefined => {
  let best: ScannedFrameMetric | undefined;
  for (const m of metrics) {
    if (Math.abs(m.timeMs - centerMs) <= halfWindowMs) {
      if (
        best === undefined ||
        m.sharpness > best.sharpness ||
        (m.sharpness === best.sharpness &&
          Math.abs(m.timeMs - centerMs) < Math.abs(best.timeMs - centerMs))
      )
        best = m;
    }
  }
  return best;
};

/**
 * Pure Pass-1 keyframe timestamp selector guaranteeing evenly spaced anchor frames across
 * the full video duration (0%..95%+) first, then spending remaining slots (up to 12 total)
 * on the highest-scoring distinct scene and localized text-overlay changes.
 */
export const selectKeyframeTimestamps = (
  metrics: readonly ScannedFrameMetric[],
  durationMs: number,
): number[] => {
  if (metrics.length === 0) return [0];
  if (metrics.length <= 2) return metrics.map((m) => m.timeMs);

  const selectedByIndex = new Map<number, ScannedFrameMetric>();
  const addFrame = (m: ScannedFrameMetric | undefined): void => {
    if (m !== undefined) selectedByIndex.set(m.index, m);
  };

  const maxFrames = Math.min(MAX_KEYFRAMES, metrics.length);
  const startMs = metrics[0]?.timeMs ?? 0;
  const endMs = metrics.at(-1)?.timeMs ?? durationMs;
  const spanMs = Math.max(0, endMs - startMs);

  // 1. Guarantee evenly distributed anchor frames across the entire clip duration (e.g. 6 anchors 0%..95%+).
  const anchorCount =
    durationMs >= 6_000
      ? Math.min(MIN_KEYFRAMES, maxFrames)
      : Math.min(Math.max(2, Math.round(durationMs / 2_000)), maxFrames);
  const anchorHalfWindowMs =
    anchorCount > 1 ? Math.min(1_500, Math.max(400, Math.floor(spanMs / (anchorCount * 3)))) : 500;

  for (let i = 0; i < anchorCount; i += 1) {
    const ratio = anchorCount === 1 ? 0 : i / (anchorCount - 1);
    const targetMs = Math.round(startMs + ratio * spanMs);
    const windowMs = i === 0 || i === anchorCount - 1 ? 0 : anchorHalfWindowMs;
    const anchor =
      sharpestInWindow(metrics, targetMs, windowMs) ??
      metrics[Math.min(metrics.length - 1, Math.round(ratio * (metrics.length - 1)))];
    addFrame(anchor);
  }

  const minSpacingMs = Math.max(800, Math.min(2_500, Math.floor(durationMs / 14)));

  const isTooClose = (candidate: ScannedFrameMetric, spacingMs: number): boolean => {
    for (const existing of selectedByIndex.values()) {
      if (Math.abs(existing.timeMs - candidate.timeMs) < spacingMs) return true;
    }
    return false;
  };

  const isVisuallyDistinctFromNearest = (candidate: ScannedFrameMetric): boolean => {
    let nearest: ScannedFrameMetric | undefined;
    let nearestDelta = Number.POSITIVE_INFINITY;
    for (const existing of selectedByIndex.values()) {
      const delta = Math.abs(existing.timeMs - candidate.timeMs);
      if (delta < nearestDelta) {
        nearestDelta = delta;
        nearest = existing;
      }
    }
    if (nearest === undefined) return true;
    return fingerprintDistance(candidate.fingerprint, nearest.fingerprint) >= 4;
  };

  // 2. Spend remaining slots on top distinct scene changes and localized text-overlay changes.
  const changeCandidates = metrics
    .filter((m) => m.globalDiff >= GLOBAL_DIFF_THRESHOLD || m.maxTileDiff >= TILE_DIFF_THRESHOLD)
    .sort((a, b) => {
      const scoreA = (a.maxTileDiff * 1.25 + a.globalDiff) * (1 + Math.min(a.sharpness, 40) / 80);
      const scoreB = (b.maxTileDiff * 1.25 + b.globalDiff) * (1 + Math.min(b.sharpness, 40) / 80);
      return scoreB - scoreA;
    });

  for (const candidate of changeCandidates) {
    if (selectedByIndex.size >= maxFrames) break;
    if (selectedByIndex.has(candidate.index)) continue;
    const isTextRegionChange =
      candidate.maxTileDiff >= TILE_DIFF_THRESHOLD && candidate.globalDiff < GLOBAL_DIFF_THRESHOLD;
    const requiredSpacing = isTextRegionChange ? TEXT_CHANGE_MIN_SPACING_MS : minSpacingMs;
    if (isTooClose(candidate, requiredSpacing)) continue;
    if (!isTextRegionChange && !isVisuallyDistinctFromNearest(candidate)) continue;
    addFrame(candidate);
  }

  // 3. Fill largest remaining temporal gaps if slots remain on longer clips.
  while (selectedByIndex.size < maxFrames && durationMs >= 12_000) {
    const ordered = [...selectedByIndex.values()].sort((a, b) => a.timeMs - b.timeMs);
    let bestCandidate: ScannedFrameMetric | undefined;
    let bestGap = 0;

    for (let i = 0; i < ordered.length - 1; i += 1) {
      const left = ordered[i];
      const right = ordered[i + 1];
      if (left === undefined || right === undefined) continue;
      const gap = right.timeMs - left.timeMs;
      if (gap <= bestGap || gap < Math.max(4_000, minSpacingMs * 2)) continue;
      const mid = (left.timeMs + right.timeMs) / 2;
      const candidate = sharpestInWindow(metrics, mid, gap / 3);
      if (candidate !== undefined && !selectedByIndex.has(candidate.index)) {
        bestGap = gap;
        bestCandidate = candidate;
      }
    }

    if (bestCandidate === undefined) break;
    addFrame(bestCandidate);
  }

  return [...selectedByIndex.values()].sort((a, b) => a.timeMs - b.timeMs).map((m) => m.timeMs);
};

const scanVideoPass1 = async (
  ffmpegPath: string,
  inputPath: string,
  workDir: string,
  meta: VideoMetadata,
  signal?: AbortSignal,
): Promise<ScannedFrameMetric[]> => {
  const { scanW, scanH } = computeScanDimensions(meta.width, meta.height);
  const scanPath = path.join(workDir, "scan.gray");

  await runBinary(
    ffmpegPath,
    [
      ...FFMPEG_OPTIONS,
      "-i",
      inputPath,
      "-map",
      "0:V:0",
      "-an",
      "-sn",
      "-dn",
      "-vf",
      `fps=${SCAN_FPS},scale=${scanW}:${scanH}:flags=fast_bilinear`,
      "-frames:v",
      String(SCAN_MAX_FRAMES),
      "-f",
      "rawvideo",
      "-pix_fmt",
      "gray",
      "-threads",
      "1",
      "-y",
      scanPath,
    ],
    SCAN_TIMEOUT_MS,
    signal,
  );

  const frameBytes = scanW * scanH;
  const metrics: ScannedFrameMetric[] = [];
  const handle = await open(scanPath, "r");

  try {
    let prev: Uint8Array | null = null;
    let index = 0;
    let offset = 0;
    const buffers = [Buffer.alloc(frameBytes), Buffer.alloc(frameBytes)] as const;

    for (;;) {
      signal?.throwIfAborted();
      const curr = buffers[index % 2 === 0 ? 0 : 1];
      const { bytesRead } = await handle.read(curr, 0, frameBytes, offset);
      if (bytesRead < frameBytes) break;
      offset += bytesRead;

      const diffs =
        prev === null
          ? { globalDiff: 0, maxTileDiff: 0 }
          : computeFrameDiffs(prev, curr, scanW, scanH);
      const sharpness = computeSharpness(curr, scanW, scanH);
      const fingerprint = computeFingerprint(curr, scanW, scanH);
      const timeMs = Math.round((index / SCAN_FPS) * 1000);

      metrics.push({
        index,
        timeMs,
        globalDiff: diffs.globalDiff,
        maxTileDiff: diffs.maxTileDiff,
        sharpness,
        fingerprint,
      });

      prev = curr;
      index += 1;
      if (index >= SCAN_MAX_FRAMES) break;
    }
  } finally {
    await handle.close();
  }

  return metrics;
};

const extractAudioTrack = async (
  ffmpegPath: string,
  inputPath: string,
  workDir: string,
  signal?: AbortSignal,
): Promise<ExtractedAudioTrack | null> => {
  const attempts: readonly {
    readonly filename: string;
    readonly mimeType: "audio/mpeg" | "audio/ogg" | "audio/mp4";
    readonly codecArgs: readonly string[];
  }[] = [
    {
      filename: "audio.mp3",
      mimeType: "audio/mpeg",
      codecArgs: ["-c:a", "libmp3lame", "-b:a", "48k"],
    },
    {
      filename: "audio.ogg",
      mimeType: "audio/ogg",
      codecArgs: ["-c:a", "libopus", "-b:a", "32k"],
    },
    {
      filename: "audio.m4a",
      mimeType: "audio/mp4",
      codecArgs: ["-c:a", "aac", "-b:a", "48k"],
    },
  ];

  for (const attempt of attempts) {
    const outPath = path.join(workDir, attempt.filename);
    try {
      await runBinary(
        ffmpegPath,
        [
          ...FFMPEG_OPTIONS,
          "-i",
          inputPath,
          "-map",
          "0:a:0",
          "-map_metadata",
          "-1",
          "-map_chapters",
          "-1",
          "-vn",
          "-sn",
          "-dn",
          "-ac",
          "1",
          "-ar",
          "16000",
          ...attempt.codecArgs,
          "-t",
          String(MAX_VIDEO_DURATION_SEC),
          "-y",
          outPath,
        ],
        EXTRACT_TIMEOUT_MS,
        signal,
      );
      const info = await stat(outPath);
      if (info.size > 0 && info.size <= MAX_AUDIO_BYTES) {
        const buffer = await readFile(outPath);
        return {
          buffer,
          mimeType: attempt.mimeType,
          filename: attempt.filename,
          bytes: buffer.byteLength,
        };
      }
    } catch {
      signal?.throwIfAborted();
    }
  }
  return null;
};

const extractKeyframeAt = async (
  ffmpegPath: string,
  inputPath: string,
  workDir: string,
  timeMs: number,
  ordinal: number,
  signal?: AbortSignal,
): Promise<ExtractedVideoFrame | null> => {
  const outPath = path.join(workDir, `keyframe_${ordinal}.jpg`);
  const candidates = new Set([timeMs, Math.max(0, timeMs - 500)]);

  for (const seekMs of candidates) {
    try {
      await runBinary(
        ffmpegPath,
        [
          ...FFMPEG_OPTIONS,
          "-ss",
          (seekMs / 1000).toFixed(3),
          "-i",
          inputPath,
          "-map",
          "0:V:0",
          "-an",
          "-sn",
          "-dn",
          "-frames:v",
          "1",
          "-vf",
          "scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease",
          "-q:v",
          "3",
          "-threads",
          "1",
          "-y",
          outPath,
        ],
        FRAME_TIMEOUT_MS,
        signal,
      );

      const info = await stat(outPath).catch(() => null);
      if (info !== null && info.size > 0) {
        const buffer = await readFile(outPath);
        const imgMeta = await sharp(buffer, { limitInputPixels: 40_000_000, pages: 1 }).metadata();
        if (
          imgMeta.width !== undefined &&
          imgMeta.height !== undefined &&
          imgMeta.width > 0 &&
          imgMeta.height > 0
        ) {
          return {
            buffer,
            mimeType: "image/jpeg",
            bytes: buffer.byteLength,
            width: imgMeta.width,
            height: imgMeta.height,
            timeMs: seekMs,
          };
        }
      }
    } catch {
      signal?.throwIfAborted();
    }
  }

  return null;
};

export const createVideoProcessor = (config: MediaConfig): VideoProcessorPort => {
  let cachedAvailability: VideoAvailability | null = null;

  const checkAvailability = async (): Promise<VideoAvailability> => {
    if (cachedAvailability !== null) return cachedAvailability;
    try {
      await runBinary(config.ffprobePath, ["-version"], 5_000);
      await runBinary(config.ffmpegPath, ["-version"], 5_000);
      cachedAvailability = { available: true };
    } catch (error) {
      cachedAvailability = {
        available: false,
        reason:
          error instanceof Error
            ? `ffmpeg/ffprobe unavailable: ${error.message}`
            : "ffmpeg/ffprobe unavailable",
      };
    }
    return cachedAvailability;
  };

  return {
    checkAvailability,

    async processVideo(input: VideoProcessInput): Promise<VideoProcessResult> {
      input.signal?.throwIfAborted();
      const availability = await checkAvailability();
      if (!availability.available) {
        return {
          ok: false,
          reason: "unavailable",
          message:
            "Video processing is unavailable on this server because ffmpeg/ffprobe is not installed.",
        };
      }

      // 1. Inspect container & streams via ffprobe BEFORE decoding anything.
      let meta: VideoMetadata;
      let durationSec: number | null;
      try {
        const res = await runBinary(
          config.ffprobePath,
          [
            "-v",
            "error",
            ...INPUT_OPTIONS,
            "-print_format",
            "json",
            "-show_entries",
            "format=duration:stream=codec_type,width,height,duration:stream_disposition=attached_pic:stream_side_data=rotation",
            input.inputPath,
          ],
          PROBE_TIMEOUT_MS,
          input.signal,
        );
        const probe = parseProbeOutput(res.stdout);
        if ("error" in probe) {
          return { ok: false, reason: "unreadable", message: probe.error };
        }
        meta = probe;
        durationSec = meta.durationSec ?? (await measureStreamDuration(config.ffmpegPath, input));
      } catch {
        input.signal?.throwIfAborted();
        return {
          ok: false,
          reason: "unreadable",
          message: "Video file could not be read or has an unsupported container format.",
        };
      }

      if (durationSec === null) {
        return {
          ok: false,
          reason: "unreadable",
          message: "Video duration could not be determined",
        };
      }
      if (durationSec > MAX_VIDEO_DURATION_SEC) {
        return {
          ok: false,
          reason: "too_long",
          message: `Video is too long (${Math.round(durationSec)}s). Maximum supported length is 5 minutes.`,
        };
      }

      const durationMs = Math.round(durationSec * 1000);
      const workDir = await mkdtemp(path.join(os.tmpdir(), "forkcast-video-"));
      try {
        await chmod(workDir, 0o700);

        const audio = meta.hasAudio
          ? await extractAudioTrack(config.ffmpegPath, input.inputPath, workDir, input.signal)
          : null;

        const scanned = await scanVideoPass1(
          config.ffmpegPath,
          input.inputPath,
          workDir,
          meta,
          input.signal,
        );
        const timestamps = selectKeyframeTimestamps(scanned, durationMs);

        const frames: ExtractedVideoFrame[] = [];
        for (let i = 0; i < timestamps.length; i += 1) {
          const ts = timestamps[i];
          if (ts === undefined) continue;
          const frame = await extractKeyframeAt(
            config.ffmpegPath,
            input.inputPath,
            workDir,
            ts,
            i,
            input.signal,
          );
          if (frame !== null && frame.timeMs > (frames.at(-1)?.timeMs ?? -1)) frames.push(frame);
        }

        if (frames.length === 0) {
          return {
            ok: false,
            reason: "unreadable",
            message: "Could not extract any readable video frames.",
          };
        }

        return {
          ok: true,
          durationMs,
          width: meta.width,
          height: meta.height,
          hasAudio: meta.hasAudio,
          audio,
          frames,
        };
      } catch {
        input.signal?.throwIfAborted();
        return {
          ok: false,
          reason: "unreadable",
          message: "Video decoding failed or timed out.",
        };
      } finally {
        await rm(workDir, { recursive: true, force: true });
      }
    },
  };
};
