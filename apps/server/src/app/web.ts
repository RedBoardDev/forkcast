import { createReadStream } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { extname, join, relative, sep } from "node:path";
import { ERROR_CODES, webApp } from "@forkcast/core/contracts";
import type { FastifyInstance } from "fastify";
import { AppError } from "../kit/errors/app-error";
import { registerRoute } from "../kit/routes/register-route";

const types = new Map([
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".webp", "image/webp"],
  [".svg", "image/svg+xml"],
  [".woff2", "font/woff2"],
  [".ttf", "font/ttf"],
  [".wasm", "application/wasm"],
]);

// Publish only generated assets. A request never supplies a filesystem path.
const assetManifest = async (root: string) => {
  const files = new Map<string, { path: string; contentType: string }>();
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const key = relative(root, path).split(sep).join("/");
    const contentType = types.get(extname(entry.name));
    if (contentType && (key.startsWith("_expo/") || key.startsWith("assets/"))) {
      files.set(key, { path, contentType });
    }
  }
  return files;
};

const navigation = (path: string, accept?: string) =>
  path === "" ||
  path === "index.html" ||
  (!!accept?.includes("text/html") &&
    !/^(?:v\d+|health|assets|_expo)(?:\/|$)/i.test(path) &&
    !/[.\\]/.test(path));

export const registerWebApp = async (app: FastifyInstance, root: string) => {
  const [index, assets] = await Promise.all([
    readFile(join(root, "index.html")),
    assetManifest(root),
  ]);
  registerRoute(app, webApp, async (request) => {
    const path = request.params["*"];
    const asset = assets.get(path);
    if (asset)
      return {
        contentType: asset.contentType,
        cacheControl: /[.-][\da-f]{32}(?:@\dx)?\./.test(path)
          ? "public, max-age=31536000, immutable"
          : "no-cache",
        body: createReadStream(asset.path),
      };
    if (!navigation(path, request.headers.accept))
      throw new AppError({ code: ERROR_CODES.NOT_FOUND, status: 404, message: "Route not found" });
    return {
      contentType: "text/html; charset=utf-8",
      contentLength: index.length,
      cacheControl: "no-cache",
      headers: {
        "Content-Security-Policy":
          "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob: https:; media-src 'self' blob:; worker-src 'self' blob:",
      },
      body: index,
    };
  });
};
