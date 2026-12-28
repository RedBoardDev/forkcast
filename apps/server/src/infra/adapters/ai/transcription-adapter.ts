import { ERROR_CODES } from "@forkcast/core/contracts";
import { AppError } from "../../../kit/errors/app-error";
import { type AsrConfig, isLoopbackUrl } from "../../config/env";
import type {
  TranscribeInput,
  TranscribeResult,
  TranscriptionPort,
  TranscriptSegment,
} from "./port";

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const CULINARY_PROMPTS = {
  fr: "Recette de cuisine, ingrédients, grammes, millilitres, centilitres, cuillère à soupe, cuillère à café, préchauffer, thermostat.",
  en: "Recipe, ingredients, grams, milliliters, cups, tablespoon, teaspoon, preheat, degrees.",
};

const extensionForMime = (mimeType: string): string => {
  const lower = mimeType.toLowerCase();
  if (lower.includes("m4a") || lower.includes("mp4")) return "m4a";
  if (lower.includes("mpeg") || lower.includes("mp3")) return "mp3";
  if (lower.includes("wav")) return "wav";
  if (lower.includes("ogg")) return "ogg";
  if (lower.includes("webm")) return "webm";
  if (lower.includes("flac")) return "flac";
  if (lower.includes("aac")) return "aac";
  return "audio";
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const providerError = (message: string, retryable: boolean, cause?: unknown): AppError =>
  new AppError({
    code: ERROR_CODES.PROVIDER_UNAVAILABLE,
    status: 503,
    message,
    details: { retryable },
    cause,
  });

const readPayload = async (response: Response): Promise<unknown> => {
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    if ([413, 415, 422].includes(response.status)) {
      throw new AppError({
        code: ERROR_CODES.UNSUPPORTED_FILE,
        status: 422,
        message: "Transcription provider could not process this audio file",
      });
    }
    throw providerError(
      `Transcription provider returned HTTP ${response.status}`,
      response.status >= 500 || [408, 429].includes(response.status),
    );
  }
  if (response.body === null) throw providerError("Transcription response was empty", true);
  let bytes = 0;
  const chunks: Uint8Array[] = [];
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > MAX_RESPONSE_BYTES) {
      throw providerError("Transcription response exceeded the size limit", false);
    }
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
};

const validTime = (time: unknown): time is number =>
  typeof time === "number" && Number.isFinite(time) && time >= 0 && time <= 86_400;

const normalizeTranscript = (text: string): string => {
  const trimmed = text.trim();
  if (Object.values(CULINARY_PROMPTS).includes(trimmed)) return "";
  const speech = trimmed.replace(
    /(?:\[|\()(?:music|musique|silence|noise|bruit|inaudible)(?:\]|\))|[♫♪]/gi,
    "",
  );
  return speech.trim() === "" ? "" : trimmed;
};

export const createTranscriptionAdapter = (
  config: AsrConfig,
  fetchImpl: typeof fetch = fetch,
): TranscriptionPort => {
  const enabled =
    config.provider !== "off" &&
    (isLoopbackUrl(config.baseUrl) || (config.apiKey !== undefined && config.apiKey !== ""));

  return {
    enabled,

    async transcribe(input: TranscribeInput): Promise<TranscribeResult> {
      if (!enabled) {
        throw new AppError({
          code: ERROR_CODES.PROVIDER_UNAVAILABLE,
          status: 503,
          message: "Speech transcription provider is not configured",
        });
      }

      const endpoint = `${config.baseUrl.replace(/\/+$/, "")}/audio/transcriptions`;
      const form = new FormData();
      const filename = input.filename ?? `voice.${extensionForMime(input.mimeType)}`;
      input.signal?.throwIfAborted();
      const { buffer, byteOffset, byteLength } = input.audio;
      const bytes =
        buffer instanceof ArrayBuffer
          ? new Uint8Array(buffer, byteOffset, byteLength)
          : Uint8Array.from(input.audio);
      form.append("file", new Blob([bytes], { type: input.mimeType }), filename);
      form.append("model", config.model);
      const model = config.model.toLowerCase();
      form.append(
        "response_format",
        model.startsWith("gpt-") || model.startsWith("voxtral") ? "json" : "verbose_json",
      );
      const languageHint = input.language?.trim().toLowerCase().split(/[-_]/)[0];
      if (languageHint !== undefined && /^[a-z]{2}$/.test(languageHint)) {
        form.append("language", languageHint);
      }
      if (model.endsWith("-diarize")) {
        form.append("chunking_strategy", "auto");
      } else if ((languageHint === "fr" || languageHint === "en") && !model.startsWith("voxtral")) {
        form.append("prompt", CULINARY_PROMPTS[languageHint]);
      }

      const headers: Record<string, string> = {};
      if (config.apiKey !== undefined && config.apiKey !== "") {
        headers.Authorization = `Bearer ${config.apiKey}`;
      }

      const timeout = AbortSignal.timeout(60_000);
      let payload: unknown;
      try {
        const response = await fetchImpl(endpoint, {
          method: "POST",
          headers,
          body: form,
          signal: input.signal === undefined ? timeout : AbortSignal.any([timeout, input.signal]),
          redirect: "error",
        });
        payload = await readPayload(response);
      } catch (error) {
        input.signal?.throwIfAborted();
        if (error instanceof AppError) throw error;
        throw providerError("Could not read the transcription response", true, error);
      }

      if (!isRecord(payload) || typeof payload.text !== "string") {
        throw providerError("Transcription provider returned an unexpected response", false);
      }

      const segments: TranscriptSegment[] = [];
      let lastEndSec = 0;
      if (Array.isArray(payload.segments)) {
        for (const item of payload.segments) {
          if (
            isRecord(item) &&
            validTime(item.start) &&
            validTime(item.end) &&
            item.end > item.start &&
            typeof item.text === "string"
          ) {
            lastEndSec = Math.max(lastEndSec, item.end);
            const text = normalizeTranscript(item.text);
            if (text !== "") segments.push({ startSec: item.start, endSec: item.end, text });
          }
        }
      }

      segments.sort((a, b) => a.startSec - b.startSec);
      const usageSeconds = isRecord(payload.usage) ? payload.usage.seconds : null;
      const durationSec =
        [payload.duration, usageSeconds, input.durationSec, lastEndSec].find(
          (time): time is number => validTime(time) && time > 0,
        ) ?? null;
      const language = typeof payload.language === "string" ? payload.language.trim() : "";

      return {
        text: normalizeTranscript(
          payload.text.trim() || segments.map((segment) => segment.text).join(" "),
        ),
        language: /^[\p{L}][\p{L}\p{M}\d _-]{0,63}$/u.test(language) ? language : null,
        durationSec,
        segments,
      };
    },
  };
};
