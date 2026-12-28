import { describe, expect, it } from "vitest";
import { findCaptureSourceViolations } from "./imports";
import { listTsFiles } from "./repo";

const root = "apps/server/src/modules/capture/v1/sources";
const path = `${root}/example/acquire.ts`;

describe("capture source dependencies", () => {
  it.each([
    'import type { AppDeps } from "../../../../../app/deps";',
    'export * from "../../worker/process-capture";',
    'import { request } from "node:https";',
    'await import("../../../../../infra/adapters/http/page-fetcher");',
    'const client = require("@prisma/client");',
    'import type { Prisma } from "../../../../../infra/db/generated/client";',
  ])("rejects a dependency outside the source port: %s", (code) => {
    expect(findCaptureSourceViolations([{ path, content: `// source\n${code}` }])).toEqual([
      { path, line: 2, rule: "capture-source-outside-port" },
    ]);
  });

  it.each(["fetch", "globalThis.fetch", "global.fetch"])("rejects direct %s calls", (fn) => {
    expect(findCaptureSourceViolations([{ path, content: `await ${fn}(url);` }])).toEqual([
      { path, line: 1, rule: "capture-source-direct-fetch" },
    ]);
  });

  it("allows source helpers and core policies", () => {
    const content = [
      'import { isSocialHost } from "@forkcast/core/capture";',
      'import type { CaptureReasonCode } from "@forkcast/core/contracts";',
      'import { match } from "./match";',
      'import type { UrlSource } from "../page";',
      'import { needsInput } from "../../domain/outcome";',
      'import type { FetchedPage } from "../../../../../infra/adapters/http/port";',
      "await reader.fetchPage();",
      "// fetch(url);",
      '// import { request } from "node:https";',
    ].join("\n");
    expect(findCaptureSourceViolations([{ path, content }])).toEqual([]);
  });

  it("keeps all production sources behind their ports", () => {
    expect(findCaptureSourceViolations(listTsFiles(root))).toEqual([]);
  });
});
