import { builtinModules } from "node:module";
import { posix } from "node:path";
import ts from "typescript";
import type { Violation } from "./private-paths";
import type { SourceFile } from "./repo";

const NODE_BUILTINS: ReadonlySet<string> = new Set(builtinModules);
const PLATFORM_PACKAGES: ReadonlySet<string> = new Set([
  "fastify",
  "pg",
  "prisma",
  "expo",
  "react-native",
]);
const PLATFORM_PREFIXES = [
  "node:",
  "@fastify/",
  "@prisma/",
  "@expo/",
  "@react-native/",
  "@forkcast/server",
  "fastify-",
  "expo-",
  "expo/",
  "react-native-",
  "react-native/",
];

/** `@forkcast/core` runs on the server, the app and the web: it imports no platform API. */
const isPlatformImport = (specifier: string): boolean =>
  NODE_BUILTINS.has(specifier.split("/")[0] ?? "") ||
  PLATFORM_PACKAGES.has(specifier.split("/")[0] ?? "") ||
  PLATFORM_PREFIXES.some((prefix) => specifier.startsWith(prefix));

const CAPTURE_IMPORT = /(^|\/)capture(\/|\.[jt]sx?$|$)/;

const isCaptureImport = (specifier: string): boolean =>
  CAPTURE_IMPORT.test(specifier) &&
  (specifier.startsWith(".") || specifier.startsWith("@forkcast/core"));

const findImports = (
  files: readonly SourceFile[],
  matches: (specifier: string, file: string) => boolean,
  rule: string,
): Violation[] =>
  files.flatMap((file) => {
    const references = ts.preProcessFile(file.content, true, true).importedFiles;
    return references
      .filter((ref) => matches(ref.fileName, file.path))
      .map((ref) => ({
        path: file.path,
        line: file.content.slice(0, ref.pos).split("\n").length,
        rule,
      }));
  });

export const findMisplacedProviderImports = (files: readonly SourceFile[]): Violation[] =>
  findImports(
    files.filter((file) => !file.path.startsWith("apps/server/src/infra/adapters/ai/")),
    (specifier) => /^(?:ai(?:\/|$)|@ai-sdk\/|@anthropic-ai\/|openai(?:\/|$))/.test(specifier),
    "provider-outside-ai-adapter",
  );

export const findPlatformImports = (files: readonly SourceFile[]): Violation[] =>
  findImports(files, isPlatformImport, "core-platform-import");

/** `./domain` never imports `./capture`. */
export const findDomainToCaptureImports = (files: readonly SourceFile[]): Violation[] =>
  findImports(files, isCaptureImport, "domain-imports-capture");

const CAPTURE_V1 = "apps/server/src/modules/capture/v1/";
const SOURCE_DIRECTORY = `${CAPTURE_V1}sources/`;

const outsideSourcePort = (specifier: string, file: string): boolean => {
  if (/^@forkcast\/core\/(contracts|domain|capture)$/.test(specifier)) return false;
  if (!specifier.startsWith(".")) return true;
  const target = posix.join(posix.dirname(file), specifier);
  return (
    !target.startsWith(SOURCE_DIRECTORY) &&
    !target.startsWith(`${CAPTURE_V1}domain/`) &&
    !/^apps\/server\/src\/infra\/adapters\/(ai|http|media)\/port(\.ts)?$/.test(target)
  );
};

const directFetchCalls = (file: SourceFile): Violation[] => {
  const tree = ts.createSourceFile(file.path, file.content, ts.ScriptTarget.Latest);
  const violations: Violation[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      /^(?:(?:globalThis|global)\.)?fetch$/.test(node.expression.getText(tree))
    ) {
      const { line } = tree.getLineAndCharacterOfPosition(node.getStart(tree));
      violations.push({ path: file.path, line: line + 1, rule: "capture-source-direct-fetch" });
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return violations;
};

export const findCaptureSourceViolations = (files: readonly SourceFile[]): Violation[] => {
  const sources = files.filter(
    (file) => file.path.startsWith(SOURCE_DIRECTORY) && !file.path.endsWith(".test.ts"),
  );
  return [
    ...findImports(sources, outsideSourcePort, "capture-source-outside-port"),
    ...sources.flatMap(directFetchCalls),
  ];
};
