import { httpUrlSchema } from "@forkcast/core/contracts";
import { z } from "zod";
import { aiDefaults, aiProviderSchema, asrProviderSchema, groqBaseUrl } from "./ai-profiles";

const roleSchema = z.enum(["all", "api", "worker"]);
const aiStructuredModeSchema = z.enum(["schema", "json_repair"]);
const optionalModel = z
  .union([z.literal("").transform(() => undefined), z.string().trim().min(1)])
  .optional();

export const isLoopbackUrl = (rawUrl: string): boolean => {
  try {
    const hostname = new URL(rawUrl).hostname.toLowerCase();
    return (
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "::1" ||
      hostname === "[::1]"
    );
  } catch {
    return false;
  }
};

const optionalNonEmptyString = z
  .string()
  .optional()
  .transform((value) => (value === undefined || value.trim() === "" ? undefined : value.trim()));

const baseUrl = httpUrlSchema
  .pipe(z.url())
  .refine((value) => !/[?#\\]/.test(value), "Expected a base URL without a query or fragment");
const databaseEnv = z.object({
  FORKCAST_DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
});
const pairingEnv = z.object({ FORKCAST_PUBLIC_URL: baseUrl });
const mediaEnv = z.object({ FORKCAST_MEDIA_DIR: z.string().trim().min(1).default("./data/media") });

const envBool = (defaultValue: "true" | "false") =>
  z
    .enum(["true", "false"])
    .default(defaultValue)
    .transform((value) => value === "true");

const envSchema = z
  .object({
    FORKCAST_ROLE: roleSchema.default("all"),
    ...databaseEnv.shape,
    ...pairingEnv.shape,
    FORKCAST_SECRET_KEY: z.string().trim().min(32, "must be at least 32 characters"),
    FORKCAST_HOST: z.string().default("0.0.0.0"),
    FORKCAST_PORT: z.coerce.number().int().min(1).max(65535).default(8080),
    FORKCAST_LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
    FORKCAST_INSTANCE_NAME: z.string().min(1).default("Forkcast"),
    FORKCAST_VERSION: z.string().min(1).default("0.0.0-dev"),
    FORKCAST_MAX_UPLOAD_MB: z.coerce.number().int().positive().default(200),
    FORKCAST_TRUST_PROXY: envBool("false"),

    ...mediaEnv.shape,
    FORKCAST_FFMPEG_PATH: optionalNonEmptyString,
    FORKCAST_FFPROBE_PATH: optionalNonEmptyString,

    FORKCAST_AI_PROVIDER: aiProviderSchema,
    FORKCAST_AI_API_KEY: optionalNonEmptyString,
    FORKCAST_AI_BASE_URL: optionalNonEmptyString.pipe(baseUrl.optional()),
    FORKCAST_AI_MODEL_TEXT: optionalModel,
    FORKCAST_AI_MODEL_VISION: optionalModel,
    FORKCAST_AI_MODEL_ESCALATION: optionalModel,
    FORKCAST_AI_STRUCTURED_MODE: optionalNonEmptyString.pipe(aiStructuredModeSchema.optional()),

    FORKCAST_ASR_PROVIDER: asrProviderSchema,
    FORKCAST_ASR_BASE_URL: optionalNonEmptyString.pipe(baseUrl.optional()),
    FORKCAST_ASR_API_KEY: optionalNonEmptyString,
    FORKCAST_ASR_MODEL: z.string().trim().min(1).default("whisper-large-v3-turbo"),

    FORKCAST_CAPTURE_WORKERS_ENABLED: envBool("true"),
  })
  .superRefine((env, ctx) => {
    const ai = env.FORKCAST_AI_PROVIDER;
    const endpoint = env.FORKCAST_AI_BASE_URL;
    const fixedUrl = aiDefaults(ai).baseUrl;
    if (fixedUrl && endpoint && endpoint.replace(/\/$/, "") !== fixedUrl) {
      ctx.addIssue({
        code: "custom",
        path: ["FORKCAST_AI_BASE_URL"],
        message: "use openai-compatible for a custom endpoint",
      });
    }
    if (ai === "openai-compatible" && !endpoint) {
      ctx.addIssue({
        code: "custom",
        path: ["FORKCAST_AI_BASE_URL"],
        message: "required for openai-compatible",
      });
    }
    const local = ai === "openai-compatible" && endpoint && isLoopbackUrl(endpoint);
    if (ai !== "off" && !local && !env.FORKCAST_AI_API_KEY) {
      ctx.addIssue({
        code: "custom",
        path: ["FORKCAST_AI_API_KEY"],
        message: "set FORKCAST_AI_API_KEY or FORKCAST_AI_API_KEY_FILE for this provider",
      });
    }

    const asr = env.FORKCAST_ASR_PROVIDER;
    const speechUrl = env.FORKCAST_ASR_BASE_URL ?? groqBaseUrl;
    if (asr === "groq" && speechUrl.replace(/\/$/, "") !== groqBaseUrl) {
      ctx.addIssue({
        code: "custom",
        path: ["FORKCAST_ASR_BASE_URL"],
        message: "use openai-compatible for a custom endpoint",
      });
    }
    const shared = ai === "groq" && asr === "groq" && env.FORKCAST_AI_API_KEY;
    if (asr !== "off" && !isLoopbackUrl(speechUrl) && !env.FORKCAST_ASR_API_KEY && !shared) {
      ctx.addIssue({
        code: "custom",
        path: ["FORKCAST_ASR_API_KEY"],
        message: "set FORKCAST_ASR_API_KEY or FORKCAST_ASR_API_KEY_FILE for this provider",
      });
    }
  });

type Role = z.infer<typeof roleSchema>;
type AiProvider = z.infer<typeof aiProviderSchema>;
type AiStructuredMode = z.infer<typeof aiStructuredModeSchema>;
type AsrProvider = z.infer<typeof asrProviderSchema>;

export interface AiConfig {
  readonly provider: AiProvider;
  readonly apiKey: string | undefined;
  readonly baseUrl: string | undefined;
  readonly modelText: string;
  readonly modelVision: string;
  readonly modelEscalation: string | undefined;
  readonly structuredMode: AiStructuredMode;
}

export interface AsrConfig {
  readonly provider: AsrProvider;
  readonly baseUrl: string;
  readonly apiKey: string | undefined;
  readonly model: string;
}

export interface MediaConfig {
  readonly ffmpegPath: string;
  readonly ffprobePath: string;
}

export interface Config {
  readonly role: Role;
  readonly databaseUrl: string;
  readonly publicUrl: string;
  readonly secretKey: string;
  readonly host: string;
  readonly port: number;
  readonly logLevel: "fatal" | "error" | "warn" | "info" | "debug" | "trace" | "silent";
  readonly instanceName: string;
  readonly version: string;
  readonly maxUploadMb: number;
  readonly trustProxy: boolean;
  readonly mediaDir: string;
  readonly media: MediaConfig;
  readonly ai: AiConfig;
  readonly asr: AsrConfig;
  readonly captureWorkersEnabled: boolean;
}

export type EnvSource = Readonly<Record<string, string | undefined>>;
export type ReadSecretFile = (path: string) => string;

const configError = (message: string, options?: ErrorOptions): Error =>
  Object.assign(new Error(message, options), { name: "ConfigError" });

export const isConfigError = (error: unknown): error is Error & { name: "ConfigError" } =>
  error instanceof Error && error.name === "ConfigError";

const SECRET_NAMES = [
  "FORKCAST_DATABASE_URL",
  "FORKCAST_SECRET_KEY",
  "FORKCAST_AI_API_KEY",
  "FORKCAST_ASR_API_KEY",
] as const;

const withSecretFiles = (
  source: EnvSource,
  readSecretFile: ReadSecretFile,
  names: readonly (typeof SECRET_NAMES)[number][] = SECRET_NAMES,
): EnvSource => {
  const resolved: Record<string, string | undefined> = { ...source };
  for (const name of names) {
    const filePath = source[`${name}_FILE`];
    if (filePath === undefined || filePath === "") continue;
    if (source[name] !== undefined && source[name] !== "") {
      throw configError(`${name} and ${name}_FILE are both set; set only one`);
    }
    try {
      resolved[name] = readSecretFile(filePath).trim();
    } catch (cause) {
      throw configError(`${name}_FILE: cannot read ${filePath}`, { cause });
    }
  }
  return resolved;
};

const parseConfig = <T>(schema: z.ZodType<T>, source: EnvSource): T => {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((issue) => `  ${issue.path.join(".")}: ${issue.message}`);
    throw configError(`Invalid configuration:\n${lines.join("\n")}`);
  }
  return parsed.data;
};

export const parseDatabaseUrl = (source: EnvSource, readSecretFile: ReadSecretFile): string =>
  parseConfig(databaseEnv, withSecretFiles(source, readSecretFile, ["FORKCAST_DATABASE_URL"]))
    .FORKCAST_DATABASE_URL;

export const parsePublicUrl = (source: EnvSource): string =>
  parseConfig(pairingEnv, source).FORKCAST_PUBLIC_URL;

export const parseMediaDir = (source: EnvSource): string =>
  parseConfig(mediaEnv, source).FORKCAST_MEDIA_DIR;

export const parseEnv = (source: EnvSource, readSecretFile: ReadSecretFile): Config => {
  const env = parseConfig(envSchema, withSecretFiles(source, readSecretFile));
  const profile = aiDefaults(env.FORKCAST_AI_PROVIDER);
  const text = env.FORKCAST_AI_MODEL_TEXT ?? profile.text;
  const escalation = env.FORKCAST_AI_MODEL_ESCALATION ?? profile.escalation;
  const sameGroqAccount =
    env.FORKCAST_ASR_PROVIDER === "groq" && env.FORKCAST_AI_PROVIDER === "groq";
  return {
    role: env.FORKCAST_ROLE,
    databaseUrl: env.FORKCAST_DATABASE_URL,
    publicUrl: env.FORKCAST_PUBLIC_URL,
    secretKey: env.FORKCAST_SECRET_KEY,
    host: env.FORKCAST_HOST,
    port: env.FORKCAST_PORT,
    logLevel: env.FORKCAST_LOG_LEVEL,
    instanceName: env.FORKCAST_INSTANCE_NAME,
    version: env.FORKCAST_VERSION,
    maxUploadMb: env.FORKCAST_MAX_UPLOAD_MB,
    trustProxy: env.FORKCAST_TRUST_PROXY,
    mediaDir: env.FORKCAST_MEDIA_DIR,
    media: {
      ffmpegPath: env.FORKCAST_FFMPEG_PATH ?? "ffmpeg",
      ffprobePath: env.FORKCAST_FFPROBE_PATH ?? "ffprobe",
    },
    ai: {
      provider: env.FORKCAST_AI_PROVIDER,
      apiKey: env.FORKCAST_AI_API_KEY,
      baseUrl: profile.baseUrl ?? env.FORKCAST_AI_BASE_URL,
      modelText: text,
      modelVision: env.FORKCAST_AI_MODEL_VISION ?? profile.vision ?? text,
      modelEscalation: escalation === "off" ? undefined : escalation,
      structuredMode: env.FORKCAST_AI_STRUCTURED_MODE ?? profile.structuredMode ?? "schema",
    },
    asr: {
      provider: env.FORKCAST_ASR_PROVIDER,
      baseUrl: env.FORKCAST_ASR_BASE_URL ?? groqBaseUrl,
      apiKey: env.FORKCAST_ASR_API_KEY ?? (sameGroqAccount ? env.FORKCAST_AI_API_KEY : undefined),
      model: env.FORKCAST_ASR_MODEL,
    },
    captureWorkersEnabled: env.FORKCAST_CAPTURE_WORKERS_ENABLED,
  };
};
