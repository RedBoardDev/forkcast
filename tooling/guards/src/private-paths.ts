import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT, type SourceFile } from "./repo";

export interface Violation {
  readonly path: string;
  readonly line: number;
  readonly rule: string;
}

const HOME_PATH = /(?:\/Users\/|\/home\/|[A-Za-z]:\\Users\\)[A-Za-z0-9._-]{2,}[/\\]/;

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Names come from `FORKCAST_PRIVATE_NAMES` (comma list) and the untracked `.private-names`. */
export const loadForbiddenNames = (
  env: Readonly<Record<string, string | undefined>> = process.env,
  root: string = REPO_ROOT,
): string[] => {
  const fromEnv = (env.FORKCAST_PRIVATE_NAMES ?? "").split(",");
  const file = join(root, ".private-names");
  const fromFile = existsSync(file) ? readFileSync(file, "utf8").split("\n") : [];
  return [...fromEnv, ...fromFile].map((name) => name.trim()).filter((name) => name !== "");
};

export const findPrivatePathViolations = (
  files: readonly SourceFile[],
  forbiddenNames: readonly string[],
): Violation[] => {
  const nameRules = forbiddenNames.map((name) => ({
    rule: "private-name",
    pattern: new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(name)}(?![A-Za-z0-9])`, "i"),
  }));
  const rules = [{ rule: "home-path", pattern: HOME_PATH }, ...nameRules];
  const violations: Violation[] = [];
  for (const file of files) {
    for (const { rule, pattern } of rules) {
      if (pattern.test(file.path)) violations.push({ path: file.path, line: 0, rule });
    }
    file.content.split("\n").forEach((text, index) => {
      for (const { rule, pattern } of rules) {
        if (pattern.test(text)) violations.push({ path: file.path, line: index + 1, rule });
      }
    });
  }
  return violations;
};
