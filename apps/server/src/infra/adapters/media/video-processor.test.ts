import { execFile } from "node:child_process";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createVideoProcessor,
  type ScannedFrameMetric,
  selectKeyframeTimestamps,
} from "./video-processor";

const execFileAsync = promisify(execFile);

const resolveBinary = (envName: string, fallback: string): string =>
  process.env[envName] || fallback;

const ffmpegPath = resolveBinary("FORKCAST_FFMPEG_PATH", "ffmpeg");
const ffprobePath = resolveBinary("FORKCAST_FFPROBE_PATH", "ffprobe");

describe("createVideoProcessor", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "forkcast-video-test-"));
  });

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("extracts audio track and multiple distinct JPEG keyframes with timestamps from a real synthetic MP4 and cleans up temp dirs", async () => {
    const processor = createVideoProcessor({ ffmpegPath, ffprobePath });

    const availability = await processor.checkAvailability();
    expect(availability.available).toBe(true);

    const videoPath = path.join(tmpDir, "synthetic.mp4");

    // 4-second synthetic MP4:
    // - 0..2s: orange scene with a dark caption box in upper-left
    // - 2..4s: blue scene with a white box in lower-right
    // - audio: 440Hz sine wave
    await execFileAsync(ffmpegPath, [
      "-nostdin",
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=#e07030:s=640x360:d=2:r=24,drawbox=x=40:y=40:w=220:h=80:color=black@0.9:t=fill",
      "-f",
      "lavfi",
      "-i",
      "color=c=#2050b0:s=640x360:d=2:r=24,drawbox=x=340:y=220:w=240:h=90:color=white@0.9:t=fill",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=4",
      "-filter_complex",
      "[0:v][1:v]concat=n=2:v=1:a=0[v]",
      "-map",
      "[v]",
      "-map",
      "2:a",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-shortest",
      "-metadata",
      "title=Private recording title",
      "-y",
      videoPath,
    ]);

    const tempBefore = (await readdir(os.tmpdir())).filter((name) =>
      name.startsWith("forkcast-video-"),
    );

    const result = await processor.processVideo({ inputPath: videoPath });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.durationMs).toBeGreaterThanOrEqual(3500);
    expect(result.durationMs).toBeLessThanOrEqual(4500);
    expect(result.width).toBe(640);
    expect(result.height).toBe(360);
    expect(result.hasAudio).toBe(true);
    expect(result.audio).not.toBeNull();
    expect(result.audio?.bytes ?? 0).toBeGreaterThan(1000);
    expect(result.audio?.buffer.includes("Private recording title")).toBe(false);

    expect(result.frames.length).toBeGreaterThanOrEqual(2);
    expect(result.frames.length).toBeLessThanOrEqual(12);

    // Timestamps are strictly ascending and frames are valid JPEGs with distinct colors.
    for (let i = 0; i < result.frames.length; i += 1) {
      const frame = result.frames[i];
      expect(frame).toBeDefined();
      if (frame === undefined) continue;
      expect(frame.mimeType).toBe("image/jpeg");
      expect(frame.width).toBeLessThanOrEqual(1280);
      expect(frame.height).toBeLessThanOrEqual(1280);
      const meta = await sharp(frame.buffer).metadata();
      expect(meta.format).toBe("jpeg");
      if (i > 0) {
        expect(frame.timeMs).toBeGreaterThan(result.frames[i - 1]?.timeMs ?? -1);
      }
    }

    // Confirm first frame is orange-dominant and last frame is blue-dominant (two distinct scenes).
    const firstStats = await sharp(result.frames[0]?.buffer).stats();
    const lastStats = await sharp(result.frames.at(-1)?.buffer).stats();
    expect((firstStats.channels[0]?.mean ?? 0) > (firstStats.channels[2]?.mean ?? 0)).toBe(true);
    expect((lastStats.channels[2]?.mean ?? 0) > (lastStats.channels[0]?.mean ?? 0)).toBe(true);

    // Temp workDir must have been cleaned up in finally.
    const tempAfter = (await readdir(os.tmpdir())).filter((name) =>
      name.startsWith("forkcast-video-"),
    );
    expect(tempAfter).toEqual(tempBefore);
  });

  it("extracts silent WebM screen recordings without a duration header", async () => {
    const inputPath = path.join(tmpDir, "webm.bin");
    const { stdout } = await execFileAsync(
      ffmpegPath,
      [
        "-nostdin",
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "testsrc2=s=96x160:d=4:r=8",
        "-c:v",
        "libvpx",
        "-live",
        "1",
        "-f",
        "webm",
        "pipe:1",
      ],
      { encoding: "buffer" },
    );
    await writeFile(inputPath, stdout);
    const result = await createVideoProcessor({ ffmpegPath, ffprobePath }).processVideo({
      inputPath,
    });
    expect(result).toMatchObject({
      ok: true,
      hasAudio: false,
      audio: null,
      width: 96,
      height: 160,
    });
    if (!result.ok) return;
    expect(result.durationMs).toBeGreaterThanOrEqual(3800);
    expect(result.durationMs).toBeLessThanOrEqual(4100);
    expect(result.frames[0]?.timeMs).toBe(0);
    expect(result.frames.at(-1)?.timeMs).toBeGreaterThanOrEqual(3500);
  });

  it("reports display dimensions for portrait recordings stored sideways", async () => {
    const sourcePath = path.join(tmpDir, "source.mp4");
    const inputPath = path.join(tmpDir, "portrait.mp4");
    await execFileAsync(ffmpegPath, [
      "-nostdin",
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=black:s=320x180:d=2:r=8",
      "-c:v",
      "libx264",
      sourcePath,
    ]);
    const options = ["-nostdin", "-loglevel", "error", "-y"];
    try {
      await execFileAsync(ffmpegPath, [
        ...options,
        "-display_rotation:v:0",
        "90",
        "-i",
        sourcePath,
        "-c",
        "copy",
        inputPath,
      ]);
    } catch {
      // FFmpeg 5 sets the display matrix using the legacy rotate tag.
      await execFileAsync(ffmpegPath, [
        ...options,
        "-i",
        sourcePath,
        "-metadata:s:v:0",
        "rotate=90",
        "-c",
        "copy",
        inputPath,
      ]);
    }
    const result = await createVideoProcessor({ ffmpegPath, ffprobePath }).processVideo({
      inputPath,
    });
    expect(result).toMatchObject({ ok: true, width: 180, height: 320 });
    if (!result.ok) return;
    expect(result.frames[0]).toMatchObject({ width: 180, height: 320 });
  });

  it("distinguishes corrupt and overlong files from job cancellation", async () => {
    const inputPath = path.join(tmpDir, "bad.mp4");
    const processor = createVideoProcessor({ ffmpegPath, ffprobePath });
    await writeFile(inputPath, "truncated");
    await expect(processor.processVideo({ inputPath })).resolves.toMatchObject({
      ok: false,
      reason: "unreadable",
    });
    await expect(
      processor.processVideo({ inputPath, signal: AbortSignal.abort() }),
    ).rejects.toMatchObject({ name: "AbortError" });
    await execFileAsync(ffmpegPath, [
      "-nostdin",
      "-loglevel",
      "error",
      "-y",
      "-f",
      "lavfi",
      "-i",
      "color=black:s=16x16:d=310:r=1",
      "-c:v",
      "libx264",
      inputPath,
    ]);
    await expect(processor.processVideo({ inputPath })).resolves.toMatchObject({
      ok: false,
      reason: "too_long",
    });
  });

  it("handles missing ffmpeg/ffprobe binaries gracefully without crashing", async () => {
    const processor = createVideoProcessor({
      ffmpegPath: "/nonexistent/forkcast-ffmpeg-missing",
      ffprobePath: "/nonexistent/forkcast-ffprobe-missing",
    });

    const availability = await processor.checkAvailability();
    expect(availability.available).toBe(false);

    const result = await processor.processVideo({ inputPath: path.join(tmpDir, "missing.mp4") });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("unavailable");
  });

  it("preserves localized text-region changes over a static background in keyframe selection", () => {
    // Simulate a 12-second Reel where background stays static except a small text overlay changes at 3.0s and 3.5s.
    const baseFp = new Uint8Array(64).fill(120);
    const metrics: ScannedFrameMetric[] = Array.from({ length: 24 }, (_, idx) => {
      const timeMs = idx * 500;
      const isTextChange = idx === 6 || idx === 7; // 3000ms and 3500ms ("10 g" -> "100 g")
      return {
        index: idx,
        timeMs,
        globalDiff: isTextChange ? 2.5 : 0.2,
        maxTileDiff: isTextChange ? 28 : 0.5,
        sharpness: 18,
        fingerprint: baseFp,
      };
    });

    const selected = selectKeyframeTimestamps(metrics, 12_000);
    expect(selected.length).toBeGreaterThanOrEqual(6);
    expect(selected.length).toBeLessThanOrEqual(12);
    expect(selected).toContain(3000);
    expect(selected).toContain(3500);
  });

  it("guarantees evenly distributed full-span frame coverage across a 300-second low-change video", () => {
    const baseFp = new Uint8Array(64).fill(100);
    // 300s at 2 fps = 600 scanned frames with minimal scene change
    const metrics: ScannedFrameMetric[] = Array.from({ length: 600 }, (_, idx) => ({
      index: idx,
      timeMs: idx * 500,
      globalDiff: 0.3,
      maxTileDiff: 0.5,
      sharpness: 15,
      fingerprint: baseFp,
    }));

    const selected = selectKeyframeTimestamps(metrics, 300_000);
    expect(selected.length).toBeGreaterThanOrEqual(6);
    expect(selected.length).toBeLessThanOrEqual(12);
    expect(selected[0]).toBe(0);
    expect(selected.at(-1)).toBe(299_500);
    // Must cover every 60-second slice across the full 5-minute clip (never bunching in the first 60s)
    expect(selected.some((t) => t < 60_000)).toBe(true);
    expect(selected.some((t) => t >= 60_000 && t < 120_000)).toBe(true);
    expect(selected.some((t) => t >= 120_000 && t < 180_000)).toBe(true);
    expect(selected.some((t) => t >= 180_000 && t < 240_000)).toBe(true);
    expect(selected.some((t) => t >= 240_000)).toBe(true);
  });
});
