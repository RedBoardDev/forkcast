import { randomUUID } from "node:crypto";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import { ERROR_CODES } from "@forkcast/core/contracts";
import Fastify, { type FastifyInstance } from "fastify";
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
} from "fastify-type-provider-zod";
import { createAiAdapter } from "../infra/adapters/ai/ai-adapter";
import { createFridgeVision } from "../infra/adapters/ai/fridge-vision";
import { createTranscriptionAdapter } from "../infra/adapters/ai/transcription-adapter";
import { createGuardedPageFetcher } from "../infra/adapters/http/page-fetcher";
import { createImageProcessor } from "../infra/adapters/media/image-processor";
import { createVideoProcessor } from "../infra/adapters/media/video-processor";
import { createCaptureQueue } from "../infra/adapters/queue/pg-boss-queue";
import { createLocalStorage } from "../infra/adapters/storage/local-storage";
import { createSKaupat } from "../infra/adapters/stores/s-kaupat";
import { AppError } from "../kit/errors/app-error";
import { logMixin } from "../lib/request-context";
import { authModule } from "../modules/auth";
import { captureModule } from "../modules/capture";
import { markCaptureDeadLetter, processCaptureRun, runCaptureGc } from "../modules/capture/exposed";
import { catalogModule } from "../modules/catalog";
import { devicesModule } from "../modules/devices";
import { healthModule } from "../modules/health";
import { libraryModule } from "../modules/library";
import { metaModule } from "../modules/meta";
import { recipesModule } from "../modules/recipes";
import { createSearchModule } from "../modules/search";
import { createStoresModule } from "../modules/stores";
import type { AppDeps, AppDepsInput, AppModule } from "./deps";
import { authGuard } from "./plugins/auth-guard";
import { errorHandler } from "./plugins/error-handler";
import { replies } from "./plugins/replies";
import { requestContext } from "./plugins/request-context";
import { PUBLIC_ROUTES } from "./public-routes";
import { registerWebApp } from "./web";

const modules: readonly AppModule[] = [
  metaModule,
  authModule,
  devicesModule,
  catalogModule,
  recipesModule,
  libraryModule,
  captureModule,
];

export interface BuildAppOptions extends AppDepsInput {
  readonly publicRoutes?: ReadonlySet<string>;
  readonly webDir?: string;
}

/**
 * Plugin order matters: env (config in `deps`) → error handler → helmet → rate limit →
 * request context → replies → auth guard → modules → health → web.
 * The OpenAPI document plugin comes first so it sees every route.
 */
export const buildApp = async (options: BuildAppOptions): Promise<FastifyInstance> => {
  const { config, db } = options;
  const ownsQueue = options.captureQueue === undefined;
  let appRef: FastifyInstance | null = null;
  const captureQueue =
    options.captureQueue ??
    createCaptureQueue({
      databaseUrl: config.databaseUrl,
      onError: (err) => {
        appRef?.log.error(
          { err: { name: err.name, message: err.message } },
          "capture queue background error",
        );
      },
    });

  const deps: AppDeps = {
    config,
    db,
    storage: options.storage ?? createLocalStorage(config.mediaDir),
    pageFetcher: options.pageFetcher ?? createGuardedPageFetcher(),
    imageProcessor: options.imageProcessor ?? createImageProcessor(),
    videoProcessor: options.videoProcessor ?? createVideoProcessor(config.media),
    ai: options.ai ?? createAiAdapter(config.ai),
    transcription: options.transcription ?? createTranscriptionAdapter(config.asr),
    captureQueue,
  };

  const app = Fastify({
    logger: {
      level: config.logLevel,
      redact: [
        "req.headers.authorization",
        "req.headers.cookie",
        'res.headers["set-cookie"]',
        "*.token",
        "*.apiKey",
      ],
      mixin: logMixin,
    },
    genReqId: () => `req_${randomUUID()}`,
    requestIdHeader: false,
    trustProxy: config.trustProxy,
    exposeHeadRoutes: false,
    // Multipart streams have their own limits. JSON requests never need the video upload budget.
    bodyLimit: 8 * 1024 * 1024,
  });
  appRef = app;

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(swagger, {
    openapi: { info: { title: "Forkcast API", version: config.version } },
    transform: jsonSchemaTransform,
  });
  await app.register(errorHandler);
  await app.register(helmet);
  await app.register(rateLimit, {
    global: true,
    max: 300,
    timeWindow: "1 minute",
    errorResponseBuilder: (_request, context) =>
      new AppError({
        code: ERROR_CODES.RATE_LIMITED,
        status: 429,
        message: `Rate limit exceeded, retry in ${context.after}`,
      }),
  });
  await app.register(requestContext);
  await app.register(replies);
  await app.register(authGuard, {
    publicRoutes: options.publicRoutes ?? PUBLIC_ROUTES,
    db: deps.db,
  });

  const search = createSearchModule(options.fridgeVision ?? createFridgeVision(config.ai));
  const stores = createStoresModule(options.grocer ?? createSKaupat());
  for (const register of [...modules, search, stores])
    await app.register(async (scope) => register(scope, deps));
  await app.register(async (scope) => healthModule(scope, deps));

  if (options.webDir) await registerWebApp(app, options.webDir);

  if (config.captureWorkersEnabled && config.role !== "api") {
    app.addHook("onReady", async () => {
      await deps.captureQueue.start();
      await deps.captureQueue.registerWorker(
        async (payload, jobContext) => {
          try {
            await processCaptureRun(deps, payload, jobContext);
          } catch (error) {
            const safeErr =
              error instanceof Error ? { name: error.name } : { message: "unknown error" };
            app.log.error(
              {
                err: safeErr,
                captureId: payload.captureId,
                runNo: payload.runNo,
                retryCount: jobContext.retryCount,
                isFinalAttempt: jobContext.isFinalAttempt,
              },
              "capture job failed",
            );
            // pg-boss persists thrown errors, including any provider response body.
            throw new Error("Capture job failed");
          }
        },
        {
          onDeadLetter: async (payload) => {
            await markCaptureDeadLetter(deps, payload);
          },
        },
      );
      await deps.captureQueue.registerNightlyGc(async () => {
        try {
          const result = await runCaptureGc(deps.db, deps.storage);
          app.log.info(result, "nightly capture gc completed");
        } catch (error) {
          app.log.error({ err: error }, "nightly capture gc failed");
          throw error;
        }
      });
    });
  } else if (ownsQueue) {
    app.addHook("onReady", async () => {
      await deps.captureQueue.start();
    });
  }

  if (ownsQueue) {
    app.addHook("onClose", async () => {
      await deps.captureQueue.stop();
    });
  }

  return app;
};
