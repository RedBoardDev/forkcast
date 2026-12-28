import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { testConfig } from "../../../app/test-support";
import { AppError } from "../../../kit/errors/app-error";
import type { AiConfig, AsrConfig } from "../../config/env";
import { createGuardedPageFetcher } from "../http/page-fetcher";
import { createAiAdapter } from "./ai-adapter";
import { createFridgeVision } from "./fridge-vision";
import { createTranscriptionAdapter } from "./transcription-adapter";

interface CapturedRequest {
  readonly method: string;
  readonly url: string;
  readonly headers: IncomingMessage["headers"];
  readonly rawBody: Buffer;
}

const readBody = (req: IncomingMessage): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });

const startMockServer = async (
  handler: (req: CapturedRequest, res: ServerResponse) => void | Promise<void>,
): Promise<{
  readonly server: Server;
  readonly port: number;
  readonly baseUrl: string;
  readonly requests: CapturedRequest[];
}> => {
  const requests: CapturedRequest[] = [];
  const server = createServer((req, res) => {
    void (async () => {
      const rawBody = await readBody(req);
      const captured: CapturedRequest = {
        method: req.method ?? "GET",
        url: req.url ?? "/",
        headers: req.headers,
        rawBody,
      };
      requests.push(captured);
      await handler(captured, res);
    })().catch((err: unknown) => {
      res.statusCode = 500;
      res.end(err instanceof Error ? err.message : "mock server error");
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address() as AddressInfo;
  return {
    server,
    port: addr.port,
    baseUrl: `http://127.0.0.1:${addr.port}`,
    requests,
  };
};

const closeServer = (server: Server): Promise<void> =>
  new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });

const VALID_RECIPE_OBJECT = {
  title: "Quiche lorraine maison",
  language: "fr",
  description: "Classique et fondante.",
  cuisine: "Française",
  servings: 6,
  servingsEstimated: false,
  yieldLabel: null,
  prepMin: 15,
  cookMin: 35,
  totalMin: 50,
  timesEstimated: false,
  author: "Chef Marc",
  groups: [{ title: null, lines: ["200 g lardons", "3 œufs", "20 cl crème fraîche"] }],
  steps: [{ sectionTitle: null, text: "Cuire 35 min à 180 °C.", durationSec: 2100 }],
  warnings: [],
  unreadableHandwriting: false,
  uncertainLines: [],
};

const openAiChatResponse = (content: string, promptTokens = 210, completionTokens = 140) =>
  JSON.stringify({
    id: "chatcmpl-test-1",
    object: "chat.completion",
    created: 1_700_000_000,
    model: "qwen-2.5-vl",
    choices: [
      {
        index: 0,
        message: { role: "assistant", content },
        finish_reason: "stop",
      },
    ],
    usage: {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: promptTokens + completionTokens,
    },
  });

const makeAiConfig = (baseUrl: string, structuredMode: "schema" | "json_repair"): AiConfig => ({
  provider: "openai-compatible",
  apiKey: "test-wire-secret",
  baseUrl,
  modelText: "mistral-small-text",
  modelVision: "mistral-pixtral-vision",
  modelEscalation: "mistral-large-escalation",
  structuredMode,
});

const makeAsrConfig = (baseUrl: string): AsrConfig => ({
  provider: "openai-compatible",
  apiKey: "asr-wire-token",
  baseUrl,
  model: "whisper-large-v3-turbo",
});

describe("wire-level adapter tests (AI, ASR, GuardedPageFetcher)", () => {
  const activeServers: Server[] = [];

  afterEach(async () => {
    while (activeServers.length > 0) {
      const srv = activeServers.pop();
      if (srv !== undefined) await closeServer(srv);
    }
  });

  describe.each(["schema", "json_repair"] as const)("fridge vision over HTTP (%s)", (mode) => {
    it("returns just the reviewed food structure for a single photo", async () => {
      const expected = {
        items: [
          { name: "œuf", quantity: 3, unit: "piece", confidence: "clear" },
          { name: "crème", quantity: null, unit: null, confidence: "uncertain" },
        ],
      };
      const mock = await startMockServer((_req, res) => {
        const json = JSON.stringify(expected);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          openAiChatResponse(mode === "schema" ? json : `\`\`\`json\n${json}\n\`\`\``, 300, 59),
        );
      });
      activeServers.push(mock.server);
      const config = makeAiConfig(`${mock.baseUrl}/v1`, mode);
      const adapter = createFridgeVision(config);
      const result = await adapter.scan(
        { data: Buffer.from("photo"), mimeType: "image/jpeg" },
        new AbortController().signal,
      );
      expect(mock.requests).toHaveLength(1);
      const request = JSON.parse(mock.requests[0]?.rawBody.toString("utf8") ?? "{}");
      expect(request.model).toBe(config.modelVision);
      expect(request.messages[1].content).toContainEqual({
        type: "image_url",
        image_url: { url: "data:image/jpeg;base64,cGhvdG8=" },
      });
      expect(result).toEqual(expected);
    });
    it("rejects a quantity without a unit in a single request", async () => {
      const mock = await startMockServer((_req, res) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          openAiChatResponse(
            JSON.stringify({
              items: [{ name: "lait", quantity: 15, unit: null, confidence: "clear" }],
            }),
            210,
            35,
          ),
        );
      });
      activeServers.push(mock.server);
      const adapter = createFridgeVision(makeAiConfig(`${mock.baseUrl}/v1`, mode));
      await expect(
        adapter.scan(
          { data: Buffer.from("photo"), mimeType: "image/jpeg" },
          new AbortController().signal,
        ),
      ).rejects.toThrow();
      expect(mock.requests).toHaveLength(1);
    });
  });
  it("accepts an empty fridge scan for a PNG without usage metadata", async () => {
    const mock = await startMockServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      const body = JSON.parse(openAiChatResponse('{"items":[]}'));
      delete body.usage;
      res.end(JSON.stringify(body));
    });
    activeServers.push(mock.server);
    const adapter = createFridgeVision(makeAiConfig(`${mock.baseUrl}/v1`, "schema"));
    const result = await adapter.scan(
      { data: Buffer.from("empty"), mimeType: "image/png" },
      new AbortController().signal,
    );
    expect(mock.requests[0]?.rawBody.toString("utf8")).toContain("data:image/png;base64,ZW1wdHk=");
    expect(result).toEqual({ items: [] });
  });
  it.each(["gemini", "groq"] as const)(
    "extracts only recipe data with the %s preset for text and photos",
    async (provider) => {
      const { ai } = testConfig({ FORKCAST_AI_PROVIDER: provider });
      if (!ai.baseUrl) throw new Error("Missing preset URL");
      const path = new URL(ai.baseUrl).pathname;
      const mock = await startMockServer((_req, res) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(openAiChatResponse(JSON.stringify(VALID_RECIPE_OBJECT), 3000, 1500));
      });
      activeServers.push(mock.server);
      const adapter = createAiAdapter({ ...ai, baseUrl: mock.baseUrl + path });
      const recipe = await adapter.extractOrGenerateRecipe({
        intent: "extract",
        evidenceText: "250 g de farine, 2 œufs.",
      });
      expect(recipe).toEqual(VALID_RECIPE_OBJECT);
      const image = await adapter.extractOrGenerateRecipe({
        intent: "extract",
        evidenceText: "",
        images: [{ data: Buffer.from("photo"), mimeType: "image/jpeg", label: "Page 1" }],
      });
      expect(image).toEqual(VALID_RECIPE_OBJECT);
      expect(mock.requests).toHaveLength(2);
      for (const [i, req] of mock.requests.entries()) {
        expect(req.url).toBe(`${path}/chat/completions`);
        const body = JSON.parse(req.rawBody.toString("utf8"));
        expect(body.model).toBe(i === 0 ? ai.modelText : ai.modelVision);
        expect(body.response_format?.type).toBe(provider === "gemini" ? "json_schema" : undefined);
      }
      expect(mock.requests[1]?.rawBody.toString("utf8")).toContain("data:image/jpeg;base64,");
    },
  );

  describe("createAiAdapter (openai-compatible over real HTTP)", () => {
    it("sends the expected OpenAI-compatible schema and returns only a recipe", async () => {
      const mock = await startMockServer((_req, res) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(openAiChatResponse(JSON.stringify(VALID_RECIPE_OBJECT), 320, 180));
      });
      activeServers.push(mock.server);

      const adapter = createAiAdapter(makeAiConfig(`${mock.baseUrl}/v1`, "schema"));
      expect(adapter.enabled).toBe(true);

      const result = await adapter.extractOrGenerateRecipe({
        intent: "extract",
        localeHint: "fr",
        sourceUrl: "https://example.com/quiche?token=TOP_SECRET_QUERY#frag",
        evidenceText: "200 g lardons, 3 œufs, 20 cl crème fraîche. Cuire 35 min à 180 °C.",
      });

      expect(mock.requests).toHaveLength(1);
      const req = mock.requests[0];
      expect(req?.method).toBe("POST");
      expect(req?.url).toBe("/v1/chat/completions");
      expect(req?.headers.authorization).toBe("Bearer test-wire-secret");

      const sentJson = JSON.parse(req?.rawBody.toString("utf8") ?? "{}") as {
        model?: string;
        max_tokens?: number;
        messages?: Array<{ role: string; content: unknown }>;
        response_format?: {
          type?: string;
          json_schema?: { schema?: { properties?: Record<string, unknown> } };
        };
      };
      expect(sentJson.model).toBe("mistral-small-text");
      expect(sentJson.max_tokens).toBe(4096);
      expect(sentJson.messages?.[0]?.role).toBe("system");
      expect(sentJson.messages?.[1]?.role).toBe("user");
      expect(String(sentJson.messages?.[1]?.content)).toContain("200 g lardons");
      expect(String(sentJson.messages?.[1]?.content)).toContain("https://example.com/quiche");
      expect(String(sentJson.messages?.[1]?.content)).not.toContain("TOP_SECRET_QUERY");
      expect(sentJson.response_format?.type).toBe("json_schema");
      expect(sentJson.response_format?.json_schema?.schema?.properties).toMatchObject({
        title: expect.any(Object),
        groups: expect.any(Object),
        steps: expect.any(Object),
      });

      expect(result).toEqual(VALID_RECIPE_OBJECT);
    });

    it("accepts a recipe from a compatible endpoint without usage metadata", async () => {
      const mock = await startMockServer((_req, res) => {
        res.writeHead(200, { "content-type": "application/json" });
        const body = JSON.parse(openAiChatResponse(JSON.stringify(VALID_RECIPE_OBJECT)));
        delete body.usage;
        res.end(JSON.stringify(body));
      });
      activeServers.push(mock.server);
      const adapter = createAiAdapter(makeAiConfig(`${mock.baseUrl}/v1`, "schema"));
      const result = await adapter.extractOrGenerateRecipe({
        intent: "generate",
        evidenceText: "Une quiche maison",
      });
      expect(result).toEqual(VALID_RECIPE_OBJECT);
    });

    it("selects vision model for images and escalation model when escalate=true", async () => {
      const mock = await startMockServer((_req, res) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(openAiChatResponse(JSON.stringify(VALID_RECIPE_OBJECT), 800, 200));
      });
      activeServers.push(mock.server);

      const adapter = createAiAdapter(makeAiConfig(`${mock.baseUrl}/v1`, "schema"));
      const dummyImg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

      await adapter.extractOrGenerateRecipe({
        intent: "extract",
        mediaMode: "photo_pages",
        evidenceText: "",
        images: [{ data: dummyImg, mimeType: "image/jpeg", label: "Page 1" }],
      });
      await adapter.extractOrGenerateRecipe({
        intent: "extract",
        mediaMode: "photo_pages",
        evidenceText: "",
        images: [{ data: dummyImg, mimeType: "image/jpeg", label: "Page 1" }],
        escalate: true,
      });

      expect(mock.requests).toHaveLength(2);
      const firstBody = JSON.parse(mock.requests[0]?.rawBody.toString("utf8") ?? "{}") as {
        model?: string;
        messages?: Array<{ role: string; content: unknown }>;
      };
      const secondBody = JSON.parse(mock.requests[1]?.rawBody.toString("utf8") ?? "{}") as {
        model?: string;
      };
      expect(firstBody.model).toBe("mistral-pixtral-vision");
      expect(secondBody.model).toBe("mistral-large-escalation");
      expect(JSON.stringify(firstBody.messages)).toContain("Page 1");
      expect(JSON.stringify(firstBody.messages)).toContain("data:image/jpeg;base64,");
    });

    it("enforces maxRetries: 0 on HTTP 500 in BOTH schema and json_repair modes (never silently retries 3x)", async () => {
      const mock = await startMockServer((_req, res) => {
        res.writeHead(500, { "content-type": "application/json" });
        res.end(
          JSON.stringify({ error: { message: "upstream overloaded", type: "server_error" } }),
        );
      });
      activeServers.push(mock.server);

      const schemaAdapter = createAiAdapter(makeAiConfig(`${mock.baseUrl}/v1`, "schema"));
      await expect(
        schemaAdapter.extractOrGenerateRecipe({
          intent: "extract",
          evidenceText: "200 g farine, 3 œufs, cuire 10 min",
        }),
      ).rejects.toThrow();
      expect(mock.requests).toHaveLength(1);

      const repairAdapter = createAiAdapter(makeAiConfig(`${mock.baseUrl}/v1`, "json_repair"));
      await expect(
        repairAdapter.extractOrGenerateRecipe({
          intent: "extract",
          evidenceText: "200 g farine, 3 œufs, cuire 10 min",
        }),
      ).rejects.toThrow();
      // Exactly +1 request (total 2 across both modes), NEVER 3x retries!
      expect(mock.requests).toHaveLength(2);
    });

    it("performs one targeted Zod repair on malformed JSON and returns the recipe", async () => {
      let callCount = 0;
      const mock = await startMockServer((_req, res) => {
        callCount += 1;
        res.writeHead(200, { "content-type": "application/json" });
        if (callCount === 1) {
          // Invalid JSON / missing required fields on first attempt
          res.end(
            openAiChatResponse('```json\n{"title": "Quiche", "servings": "six"}\n```', 150, 40),
          );
          return;
        }
        res.end(
          openAiChatResponse(
            `\`\`\`json\n${JSON.stringify(VALID_RECIPE_OBJECT)}\n\`\`\``,
            200,
            120,
          ),
        );
      });
      activeServers.push(mock.server);

      const adapter = createAiAdapter(makeAiConfig(`${mock.baseUrl}/v1`, "json_repair"));
      const result = await adapter.extractOrGenerateRecipe({
        intent: "extract",
        evidenceText: "200 g lardons, 3 œufs, 20 cl crème fraîche.",
      });

      expect(mock.requests).toHaveLength(2);
      const repairReqBody = JSON.parse(mock.requests[1]?.rawBody.toString("utf8") ?? "{}") as {
        messages?: Array<{ role: string; content: string }>;
      };
      const repairPrompt = repairReqBody.messages?.find((m) => m.role === "user")?.content ?? "";
      expect(repairPrompt).toContain("Fix this JSON output");
      expect(repairPrompt).toContain("servings");

      expect(result).toEqual(VALID_RECIPE_OBJECT);
    });

    it("fails with AppError 503 PROVIDER_UNAVAILABLE after at most 1 repair pass when both responses are malformed", async () => {
      const mock = await startMockServer((_req, res) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(openAiChatResponse("not valid json at all {{{", 100, 20));
      });
      activeServers.push(mock.server);

      const adapter = createAiAdapter(makeAiConfig(`${mock.baseUrl}/v1`, "json_repair"));
      const error = await adapter
        .extractOrGenerateRecipe({
          intent: "extract",
          evidenceText: "200 g farine, 3 œufs",
        })
        .catch((err: unknown) => err);

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({
        status: 503,
        code: "PROVIDER_UNAVAILABLE",
        details: { invalidOutput: true, retryable: false },
      });
      expect(mock.requests).toHaveLength(2);
    });
  });

  describe("createTranscriptionAdapter (real multipart FormData over HTTP)", () => {
    it("uploads real multipart FormData to /audio/transcriptions with Bearer auth, language normalization, and parses verbose_json segments", async () => {
      const mock = await startMockServer((_req, res) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            text: "  On ajoute 200 g de farine et 3 œufs.  ",
            language: "fr",
            duration: 14.5,
            segments: [
              { start: 0, end: 6.2, text: " On ajoute 200 g de farine " },
              { start: 6.2, end: 14.5, text: " et 3 œufs. " },
            ],
          }),
        );
      });
      activeServers.push(mock.server);

      const asr = createTranscriptionAdapter(makeAsrConfig(`${mock.baseUrl}/v1`));
      expect(asr.enabled).toBe(true);

      const audioPayload = Buffer.from("FAKE_M4A_AUDIO_BINARY_PAYLOAD_XYZ");
      const result = await asr.transcribe({
        audio: audioPayload,
        mimeType: "audio/mp4",
        filename: "memo_cuisine.m4a",
        language: "fr-FR",
      });

      expect(mock.requests).toHaveLength(1);
      const req = mock.requests[0];
      expect(req?.method).toBe("POST");
      expect(req?.url).toBe("/v1/audio/transcriptions");
      expect(req?.headers.authorization).toBe("Bearer asr-wire-token");
      expect(req?.headers["content-type"]).toMatch(/^multipart\/form-data; boundary=/);

      const rawMultipart = req?.rawBody.toString("utf8") ?? "";
      expect(rawMultipart).toContain('name="file"; filename="memo_cuisine.m4a"');
      expect(rawMultipart).toContain("FAKE_M4A_AUDIO_BINARY_PAYLOAD_XYZ");
      expect(rawMultipart).toContain('name="model"\r\n\r\nwhisper-large-v3-turbo');
      expect(rawMultipart).toContain('name="response_format"\r\n\r\nverbose_json');
      expect(rawMultipart).toContain('name="language"\r\n\r\nfr');
      expect(rawMultipart).toContain('name="prompt"');

      expect(result.text).toBe("On ajoute 200 g de farine et 3 œufs.");
      expect(result.language).toBe("fr");
      expect(result.durationSec).toBe(14.5);
      expect(result.segments).toEqual([
        { startSec: 0, endSec: 6.2, text: "On ajoute 200 g de farine" },
        { startSec: 6.2, endSec: 14.5, text: "et 3 œufs." },
      ]);
    });

    it("throws AppError 503 PROVIDER_UNAVAILABLE on HTTP 500 or invalid ASR JSON response", async () => {
      let count = 0;
      const mock = await startMockServer((_req, res) => {
        count += 1;
        if (count === 1) {
          res.writeHead(500, { "content-type": "text/plain" });
          res.end("upstream error");
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ unexpected: true }));
      });
      activeServers.push(mock.server);

      const asr = createTranscriptionAdapter(makeAsrConfig(`${mock.baseUrl}/v1`));

      const err500 = await asr
        .transcribe({ audio: Buffer.from("abc"), mimeType: "audio/mpeg" })
        .catch((err: unknown) => err);
      expect(err500).toBeInstanceOf(AppError);
      expect((err500 as AppError).status).toBe(503);
      expect((err500 as AppError).code).toBe("PROVIDER_UNAVAILABLE");

      const errBadBody = await asr
        .transcribe({ audio: Buffer.from("abc"), mimeType: "audio/mpeg" })
        .catch((err: unknown) => err);
      expect(errBadBody).toBeInstanceOf(AppError);
      expect((errBadBody as AppError).status).toBe(503);
      expect((errBadBody as AppError).code).toBe("PROVIDER_UNAVAILABLE");
    });
  });

  describe("createGuardedPageFetcher (real HTTP + SSRF, redirect & 2 MiB body cap)", () => {
    it("blocks direct loopback/metadata/IPv6 private targets before opening any socket", async () => {
      const mock = await startMockServer((_req, res) => {
        res.writeHead(200, { "content-type": "text/html" });
        res.end("<html><body>secret internal service</body></html>");
      });
      activeServers.push(mock.server);

      const fetcher = createGuardedPageFetcher();
      for (const target of [
        `http://127.0.0.1:${mock.port}/admin`,
        "http://169.254.169.254/latest/meta-data/",
        `http://[::1]:${mock.port}/admin`,
        "http://localhost/secret",
      ]) {
        const err = await fetcher.fetchPage(target).catch((e: unknown) => e);
        expect(err, target).toBeInstanceOf(AppError);
        expect((err as AppError).status, target).toBe(422);
        expect((err as AppError).code, target).toBe("UNSUPPORTED_SOURCE");
      }

      // Guard blocked before any outbound HTTP request hit the local server!
      expect(mock.requests).toHaveLength(0);
    });

    it("blocks redirect to private IP, blocks > 3 redirects, and enforces 2 MiB body cap against a real local HTTP server", async () => {
      const secretHitPaths: string[] = [];
      const longOgDescription = `Description longue de recette : ${"mijoter doucement avec herbes de Provence ".repeat(75)}FIN_APRES_2500`;
      expect(longOgDescription.length).toBeGreaterThan(2_500);

      const mock = await startMockServer((req, res) => {
        if (req.url === "/recipe-long") {
          res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
          res.end(`<!doctype html><html><head>
            <title>Tarte fine</title>
            <meta property="og:description" content="${longOgDescription}" />
            <link rel="canonical" href="/canonical-tarte" />
          </head><body><article><p>200 g farine, 3 pommes, cuire 25 min.</p></article></body></html>`);
          return;
        }
        if (req.url === "/redir-private-ip") {
          res.writeHead(302, { location: `http://127.0.0.1:${mock.port}/internal-secret` });
          res.end();
          return;
        }
        if (req.url === "/redir-metadata") {
          res.writeHead(302, { location: "http://169.254.169.254/latest/meta-data/" });
          res.end();
          return;
        }
        if (req.url === "/internal-secret") {
          secretHitPaths.push(req.url);
          res.writeHead(200, { "content-type": "text/html" });
          res.end("<html><body>TOP SECRET</body></html>");
          return;
        }
        if (req.url === "/hop-1") {
          res.writeHead(302, { location: "/hop-2" });
          res.end();
          return;
        }
        if (req.url === "/hop-2") {
          res.writeHead(302, { location: "/hop-3" });
          res.end();
          return;
        }
        if (req.url === "/hop-3") {
          res.writeHead(302, { location: "/hop-4" });
          res.end();
          return;
        }
        if (req.url === "/hop-4") {
          res.writeHead(302, { location: "/recipe-long" });
          res.end();
          return;
        }
        if (req.url === "/hop-ok-1") {
          res.writeHead(302, { location: "/hop-ok-2" });
          res.end();
          return;
        }
        if (req.url === "/hop-ok-2") {
          res.writeHead(302, { location: "/hop-ok-3" });
          res.end();
          return;
        }
        if (req.url === "/hop-ok-3") {
          res.writeHead(302, { location: "/recipe-long" });
          res.end();
          return;
        }
        if (req.url === "/huge-body") {
          res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
          const head = "<html><head><title>Huge Page</title></head><body><p>START_MARKER</p><p>";
          const chunk = "a".repeat(64 * 1024);
          res.write(head);
          // Stream ~3 MiB (> 2 MiB default cap) with a sentinel placed past the 2 MiB mark.
          for (let i = 0; i < 48; i += 1) {
            res.write(chunk);
          }
          res.end("</p><p>PAST_2MIB_SENTINEL</p></body></html>");
          return;
        }
        res.writeHead(404);
        res.end("not found");
      });
      activeServers.push(mock.server);

      // Route public test hostname to our real local server while preserving real SSRF validation!
      const fetcher = createGuardedPageFetcher({
        lookupFn: async (hostname) => {
          if (hostname === "recipes.example.test") {
            return [{ address: "93.184.216.34", family: 4 }];
          }
          return [{ address: "127.0.0.1", family: 4 }];
        },
        fetchImpl: (input, init) => {
          const parsed = new URL(typeof input === "string" ? input : input.toString());
          if (parsed.hostname === "recipes.example.test") {
            parsed.hostname = "127.0.0.1";
            parsed.port = String(mock.port);
          }
          return fetch(parsed.toString(), init);
        },
      });

      // 1) Valid HTML fetch preserves og:description > 2,500 chars and resolves canonicalUrl
      const okPage = await fetcher.fetchPage("http://recipes.example.test/recipe-long");
      expect(okPage.statusCode).toBe(200);
      expect(okPage.description?.length ?? 0).toBeGreaterThan(2_500);
      expect(okPage.description).toContain("FIN_APRES_2500");
      expect(okPage.canonicalUrl).toBe("http://recipes.example.test/canonical-tarte");

      // 2) Redirect to 127.0.0.1 and 169.254.169.254 are blocked before touching the target
      await expect(
        fetcher.fetchPage("http://recipes.example.test/redir-private-ip"),
      ).rejects.toThrow(/not publicly routable/);
      await expect(fetcher.fetchPage("http://recipes.example.test/redir-metadata")).rejects.toThrow(
        /not publicly routable/,
      );
      expect(secretHitPaths).toEqual([]);

      // 3) Exactly 3 redirects succeeds; 4 redirects (> 3) is blocked with 422!
      const threeHops = await fetcher.fetchPage("http://recipes.example.test/hop-ok-1");
      expect(threeHops.title).toBe("Tarte fine");

      const fourHopsErr = await fetcher
        .fetchPage("http://recipes.example.test/hop-1")
        .catch((e: unknown) => e);
      expect(fourHopsErr).toBeInstanceOf(AppError);
      expect((fourHopsErr as AppError).status).toBe(422);
      expect((fourHopsErr as AppError).message).toMatch(/Too many redirects/);

      // 4) > 2 MiB body cap stops reading at 2 MiB (sentinel beyond 2 MiB never enters parsed page)
      const hugePage = await fetcher.fetchPage("http://recipes.example.test/huge-body");
      expect(hugePage.title).toBe("Huge Page");
      expect(hugePage.mainText).toContain("START_MARKER");
      expect(hugePage.mainText).not.toContain("PAST_2MIB_SENTINEL");

      // 5) Non-2xx HTTP status (e.g. 404) is treated as a fetch error (not recipe text!)
      const err404 = await fetcher
        .fetchPage("http://recipes.example.test/does-not-exist")
        .catch((e: unknown) => e);
      expect(err404).toBeInstanceOf(AppError);
      expect((err404 as AppError).status).toBe(422);
      expect((err404 as AppError).message).toMatch(/HTTP 404/);
    });

    it("strips <script> and <style> blocks when falling back to plain body text", async () => {
      const mock = await startMockServer((_req, res) => {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(
          `<html><body><script>window.__SECRET__="LEAKED_SCRIPT_TOKEN";</script><style>.hidden{color:red;}</style><span>200 g farine, 3 oeufs</span></body></html>`,
        );
      });
      activeServers.push(mock.server);

      const fetcher = createGuardedPageFetcher({
        lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
        fetchImpl: () => fetch(`${mock.baseUrl}/`),
      });

      const page = await fetcher.fetchPage("http://recipes.example.test/tiny");
      expect(page.mainText).toContain("200 g farine");
      expect(page.mainText).not.toContain("LEAKED_SCRIPT_TOKEN");
      expect(page.mainText).not.toContain("color:red");
    });
  });
});
