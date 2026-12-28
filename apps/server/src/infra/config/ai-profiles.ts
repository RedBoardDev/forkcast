import { z } from "zod";

export const aiProviderSchema = z.enum(["off", "anthropic", "groq", "gemini", "openai-compatible"]);
export const asrProviderSchema = z.enum(["off", "groq", "openai-compatible"]);

const haikuModel = "claude-haiku-5-5";
const sonnetModel = "claude-sonnet-5-5";
export const groqBaseUrl = "https://api.groq.com/openai/v1";
export const groqVisionModel = "qwen/qwen3.8-27b";
const groqTextModel = "openai/gpt-oss-120b";
const geminiModel = "gemini-3.5-flash-lite";

interface Defaults {
  readonly baseUrl?: string;
  readonly text: string;
  readonly vision?: string;
  readonly escalation?: string;
  readonly structuredMode?: "schema" | "json_repair";
}

const defaults: Record<z.infer<typeof aiProviderSchema>, Defaults> = {
  off: { text: "off" },
  anthropic: { text: haikuModel, vision: haikuModel, escalation: sonnetModel },
  groq: {
    baseUrl: groqBaseUrl,
    text: groqTextModel,
    vision: groqVisionModel,
    structuredMode: "json_repair",
  },
  gemini: { baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", text: geminiModel },
  // Existing compatible endpoints can serve the original Anthropic model ids.
  "openai-compatible": { text: haikuModel },
};

export const aiDefaults = (provider: z.infer<typeof aiProviderSchema>) => defaults[provider];
