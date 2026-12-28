import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export interface SourceFile {
  readonly path: string;
  readonly content: string;
}

export const REPO_ROOT = resolve(import.meta.dirname, "../../..");

const BINARY_EXTENSIONS = /\.(png|jpe?g|gif|webp|ico|icns|ttf|otf|woff2?|zip|gz|pdf|mp4|mov)$/i;

/** Every file git tracks or would track: tracked plus untracked, minus ignored. */
export const listRepoFiles = (root: string = REPO_ROOT): string[] => {
  const result = spawnSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
    { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  if (result.status !== 0) {
    throw new Error(`git ls-files failed: ${result.stderr}`);
  }
  return result.stdout
    .split("\0")
    .filter((path) => path !== "" && existsSync(join(root, path)))
    .filter((path) => !BINARY_EXTENSIONS.test(path));
};

export const readSourceFiles = (paths: readonly string[], root: string = REPO_ROOT): SourceFile[] =>
  paths.flatMap((path) => {
    const buffer = readFileSync(join(root, path));
    if (buffer.subarray(0, 8000).includes(0)) return [];
    return [{ path, content: buffer.toString("utf8") }];
  });

/** TypeScript files below `dir`, as repo-relative paths. */
export const listTsFiles = (dir: string, root: string = REPO_ROOT): SourceFile[] =>
  readdirSync(join(root, dir), { recursive: true, encoding: "utf8" })
    .filter((entry) => /\.[cm]?tsx?$/.test(entry))
    .map((entry) => join(dir, entry))
    .map((path) => ({ path, content: readFileSync(join(root, path), "utf8") }));
