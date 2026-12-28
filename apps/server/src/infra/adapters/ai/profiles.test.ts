import { describe, expect, it, vi } from "vitest";
import { testConfig } from "../../../app/test-support";
import { createAiAdapter } from "./ai-adapter";
import { createFridgeVision } from "./fridge-vision";
import { createTranscriptionAdapter } from "./transcription-adapter";

const off = {
  FORKCAST_AI_PROVIDER: "off",
  FORKCAST_ASR_PROVIDER: "off",
  FORKCAST_AI_API_KEY: "",
  FORKCAST_ASR_API_KEY: "",
};

describe("self-hosted AI profiles", () => {
  it("leaves all three adapters inactive without keys, even when old URLs are still set", async () => {
    const { ai, asr } = testConfig({
      ...off,
      FORKCAST_AI_BASE_URL: "http://localhost:9000/v1",
      FORKCAST_ASR_BASE_URL: "http://localhost:8000/v1",
    });
    const fetch = vi.fn();
    const recipes = createAiAdapter(ai);
    expect(recipes.enabled).toBe(false);
    expect(createFridgeVision(ai).enabled).toBe(false);
    const speech = createTranscriptionAdapter(asr, fetch);
    expect(speech.enabled).toBe(false);
    await expect(
      speech.transcribe({ audio: Buffer.from("x"), mimeType: "audio/mpeg" }),
    ).rejects.toMatchObject({ status: 503 });
    expect(fetch).not.toHaveBeenCalled();
  });
  it("rejects a direct fridge scan when the provider is off", async () => {
    const { ai } = testConfig(off);
    await expect(
      createFridgeVision(ai).scan(
        { data: Buffer.from("photo"), mimeType: "image/jpeg" },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ status: 503, message: "AI provider is disabled" });
  });
  it("shares the Groq credential only between explicitly selected Groq endpoints", () => {
    const profile = {
      FORKCAST_AI_PROVIDER: "groq",
      FORKCAST_ASR_PROVIDER: "groq",
      FORKCAST_ASR_API_KEY: "",
    };
    const { ai, asr } = testConfig(profile);
    expect(asr.apiKey).toBe(ai.apiKey);
    expect(asr.baseUrl).toBe("https://api.groq.com/openai/v1");
    expect(ai.modelText).toBe("openai/gpt-oss-120b");
    expect(ai.modelVision).toBe("qwen/qwen3.8-27b");
    expect(createAiAdapter(ai).maxImages).toBe(3);
    expect(ai.modelEscalation).toBeUndefined();
    expect(() =>
      testConfig({ ...profile, FORKCAST_ASR_BASE_URL: "https://other.example.org/v1" }),
    ).toThrow(/FORKCAST_ASR_BASE_URL/);
    expect(() => testConfig({ ...profile, FORKCAST_ASR_PROVIDER: "openai-compatible" })).toThrow(
      /FORKCAST_ASR_API_KEY/,
    );
    expect(() => testConfig({ ...profile, FORKCAST_AI_PROVIDER: "gemini" })).toThrow(
      /FORKCAST_ASR_API_KEY/,
    );
  });
  it("uses the Gemini compatibility endpoint and allows explicit model overrides", () => {
    const profile = { FORKCAST_AI_PROVIDER: "gemini", FORKCAST_ASR_PROVIDER: "off" };
    const { ai } = testConfig(profile);
    expect(ai.baseUrl).toBe("https://generativelanguage.googleapis.com/v1beta/openai");
    expect(ai.modelText).toBe("gemini-3.5-flash-lite");
    expect(ai.modelVision).toBe(ai.modelText);
    expect(ai.modelEscalation).toBeUndefined();
    expect(
      testConfig({
        ...profile,
        FORKCAST_AI_MODEL_TEXT: "custom",
        FORKCAST_AI_MODEL_VISION: "camera",
      }).ai,
    ).toMatchObject({ modelText: "custom", modelVision: "camera" });
    expect(() =>
      testConfig({ ...profile, FORKCAST_AI_BASE_URL: "https://elsewhere.test" }),
    ).toThrow(/FORKCAST_AI_BASE_URL/);
    expect(() => testConfig({ ...profile, FORKCAST_AI_API_KEY: "" })).toThrow(
      /FORKCAST_AI_API_KEY/,
    );
  });
  it("can turn off the secondary model independently", () => {
    expect(testConfig({ FORKCAST_AI_MODEL_ESCALATION: "off" }).ai.modelEscalation).toBeUndefined();
    expect(testConfig().ai.modelEscalation).toBe("claude-sonnet-5-5");
  });
  it("exposes escalation only for a distinct secondary vision model", () => {
    const { ai } = testConfig();
    expect(createAiAdapter(ai).canEscalate).toBe(true);
    expect(createAiAdapter({ ...ai, modelEscalation: ai.modelVision }).canEscalate).toBe(false);
    expect(createAiAdapter({ ...ai, modelEscalation: undefined }).canEscalate).toBe(false);
  });
});
