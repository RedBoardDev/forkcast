import { describe, expect, it } from "vitest";
import { isConfigError, parseDatabaseUrl, parseEnv, parseMediaDir, parsePublicUrl } from "./env";

const valid = {
  FORKCAST_DATABASE_URL: "postgresql://localhost/db",
  FORKCAST_PUBLIC_URL: "https://forkcast.example.org",
  FORKCAST_SECRET_KEY: "x".repeat(32),
  FORKCAST_AI_PROVIDER: "anthropic",
  FORKCAST_AI_API_KEY: "sk-ant-test-key",
  FORKCAST_ASR_PROVIDER: "openai-compatible",
  FORKCAST_ASR_API_KEY: "gsk-test-key",
};
const noFiles = () => {
  throw new Error("no files");
};

describe("administrative commands", () => {
  it("resolves only the database secret and leaves server credentials alone", () => {
    const source = {
      FORKCAST_DATABASE_URL_FILE: "/run/secrets/db",
      FORKCAST_AI_API_KEY_FILE: "/unavailable",
      FORKCAST_PUBLIC_URL: "",
    };
    expect(
      parseDatabaseUrl(source, (path) => {
        expect(path).toBe("/run/secrets/db");
        return "postgresql://localhost/db\n";
      }),
    ).toBe(valid.FORKCAST_DATABASE_URL);
    expect(() => parseDatabaseUrl({}, noFiles)).toThrow(/FORKCAST_DATABASE_URL/);
    expect(() => parseDatabaseUrl({ ...valid, ...source }, noFiles)).toThrow(/both set/);
    expect(() => parseEnv(source, noFiles)).toThrow(/FORKCAST_DATABASE_URL_FILE/);
  });

  it("requires a public URL for pairing and uses the server storage default for GC", () => {
    expect(() => parsePublicUrl({})).toThrow(/FORKCAST_PUBLIC_URL/);
    expect(parsePublicUrl(valid)).toBe(valid.FORKCAST_PUBLIC_URL);
    expect(parseMediaDir({})).toBe(parseEnv(valid, noFiles).mediaDir);
    expect(parseMediaDir({ FORKCAST_MEDIA_DIR: "/media" })).toBe("/media");
    expect(() => parseMediaDir({ FORKCAST_MEDIA_DIR: "" })).toThrow(/FORKCAST_MEDIA_DIR/);
  });
});

describe("parseEnv", () => {
  it("applies operational and model defaults", () => {
    const config = parseEnv(valid, noFiles);
    expect(config.role).toBe("all");
    expect(config.port).toBe(8080);
    expect(config.trustProxy).toBe(false);
    expect(config.ai.provider).toBe("anthropic");
    expect(config.asr.provider).toBe("openai-compatible");
    expect(config.asr.model).toBe("whisper-large-v3-turbo");
    expect(config.captureWorkersEnabled).toBe(true);
  });

  it("fails fast with a readable message when required values are missing", () => {
    expect(() => parseEnv({}, noFiles)).toThrow(expect.toSatisfy(isConfigError));
    expect(isConfigError(new Error("other boot failure"))).toBe(false);
    expect(() => parseEnv({ ...valid, FORKCAST_SECRET_KEY: "short" }, noFiles)).toThrow(
      /FORKCAST_SECRET_KEY/,
    );
    expect(() => parseEnv({ ...valid, FORKCAST_ROLE: "boss" }, noFiles)).toThrow(/FORKCAST_ROLE/);

    const { FORKCAST_AI_PROVIDER: _aiP, FORKCAST_ASR_PROVIDER: _asrP, ...withoutProviders } = valid;
    expect(() => parseEnv(withoutProviders, noFiles)).toThrow(/FORKCAST_AI_PROVIDER/);
    expect(() => parseEnv(withoutProviders, noFiles)).toThrow(/FORKCAST_ASR_PROVIDER/);

    const { FORKCAST_AI_API_KEY: _aiK, ...withoutAiKey } = valid;
    expect(() => parseEnv(withoutAiKey, noFiles)).toThrow(/FORKCAST_AI_API_KEY/);

    const { FORKCAST_ASR_API_KEY: _asrK, ...withoutAsrKey } = valid;
    expect(() => parseEnv(withoutAsrKey, noFiles)).toThrow(/FORKCAST_ASR_API_KEY/);
  });

  it("reads secrets from their _FILE variants", () => {
    const {
      FORKCAST_SECRET_KEY: _omitSecret,
      FORKCAST_AI_API_KEY: _omitAi,
      FORKCAST_ASR_API_KEY: _omitAsr,
      ...rest
    } = valid;
    const config = parseEnv(
      {
        ...rest,
        FORKCAST_SECRET_KEY_FILE: "/run/secrets/key",
        FORKCAST_AI_API_KEY_FILE: "/run/secrets/ai",
        FORKCAST_ASR_API_KEY_FILE: "/run/secrets/asr",
      },
      (path) => {
        if (path.endsWith("/key")) return `${"y".repeat(32)}\n`;
        if (path.endsWith("/ai")) return "sk-ant-from-file\n";
        return "gsk-from-file\n";
      },
    );
    expect(config.secretKey).toBe("y".repeat(32));
    expect(config.ai.apiKey).toBe("sk-ant-from-file");
    expect(config.asr.apiKey).toBe("gsk-from-file");
  });

  it("rejects a secret set both directly and by file", () => {
    expect(() =>
      parseEnv({ ...valid, FORKCAST_SECRET_KEY_FILE: "/run/secrets/key" }, noFiles),
    ).toThrow(/both set/);
  });

  it.each([
    ["FORKCAST_DATABASE_URL", "https://example.test/"],
    ["FORKCAST_PUBLIC_URL", "https://user:pass@example.test"],
    ["FORKCAST_PUBLIC_URL", "not a URL"],
    ["FORKCAST_AI_BASE_URL", "ftp://localhost/v1"],
    ["FORKCAST_ASR_BASE_URL", "https://example.test/v1?foo=bar"],
    ["FORKCAST_ASR_BASE_URL", "https://example.test/v1#path"],
    ["FORKCAST_AI_MODEL_TEXT", "  "],
    ["FORKCAST_ASR_MODEL", "  "],
    ["FORKCAST_SECRET_KEY", " ".repeat(32)],
  ])("rejects unusable %s values at boot", (key, value) => {
    expect(() => parseEnv({ ...valid, [key]: value }, noFiles)).toThrow(key);
  });

  it("requires base URL and API key for remote openai-compatible, while allowing keyless loopback", () => {
    const { FORKCAST_AI_API_KEY: _omitAi, FORKCAST_ASR_API_KEY: _omitAsr, ...withoutKeys } = valid;

    expect(() =>
      parseEnv({ ...valid, FORKCAST_AI_PROVIDER: "openai-compatible" }, noFiles),
    ).toThrow(/FORKCAST_AI_BASE_URL/);

    expect(() =>
      parseEnv(
        {
          ...withoutKeys,
          FORKCAST_AI_PROVIDER: "openai-compatible",
          FORKCAST_AI_BASE_URL: "https://api.mistral.ai/v1",
          FORKCAST_ASR_BASE_URL: "https://api.groq.com/openai/v1",
        },
        noFiles,
      ),
    ).toThrow(/FORKCAST_AI_API_KEY/);

    const local = parseEnv(
      {
        ...withoutKeys,
        FORKCAST_AI_PROVIDER: "openai-compatible",
        FORKCAST_AI_BASE_URL: "http://127.0.0.1:11434/v1",
        FORKCAST_ASR_BASE_URL: "http://localhost:8000/v1",
      },
      noFiles,
    );
    expect(local.ai.apiKey).toBeUndefined();
    expect(local.asr.apiKey).toBeUndefined();

    const ipv6 = {
      ...withoutKeys,
      FORKCAST_AI_PROVIDER: "openai-compatible",
      FORKCAST_AI_BASE_URL: "http://[::1]:11434/v1",
      FORKCAST_ASR_BASE_URL: "http://[::1]:8000/v1",
    };
    expect(parseEnv(ipv6, noFiles).asr.apiKey).toBeUndefined();
    expect(() =>
      parseEnv({ ...ipv6, FORKCAST_ASR_BASE_URL: "https://localhost.example.test/v1" }, noFiles),
    ).toThrow(/FORKCAST_ASR_API_KEY/);
    expect(() => parseEnv({ ...ipv6, FORKCAST_AI_PROVIDER: "anthropic" }, noFiles)).toThrow(
      /FORKCAST_AI_API_KEY/,
    );
  });
});
