import { describe, expect, it } from "vitest";
import {
  findDomainToCaptureImports,
  findMisplacedProviderImports,
  findPlatformImports,
} from "./imports";
import { listTsFiles } from "./repo";

const seeded = (content: string) => [{ path: "packages/core/src/x.ts", content }];

describe("core platform neutrality", () => {
  it("fails on seeded platform imports", () => {
    for (const line of [
      'import { readFileSync } from "node:fs";',
      'import {type FastifyInstance} from\n "fastify/types/instance";',
      'export { x } from "@expo/ui";',
      'const x = require(\n"pg"\n);',
      'import path from "path";',
      'import Fastify from "fastify";',
      'import { View } from "react-native";',
      'const x = await import("@prisma/client");',
    ]) {
      expect(findPlatformImports(seeded(line)), line).toHaveLength(1);
    }
  });

  it("accepts neutral imports", () => {
    expect(findPlatformImports(seeded('import { z } from "zod";\nimport "./a";'))).toEqual([]);
  });

  it("passes on packages/core", () => {
    expect(findPlatformImports(listTsFiles("packages/core/src"))).toEqual([]);
  });
});

describe("domain never imports capture", () => {
  it("fails on seeded imports of capture", () => {
    for (const line of [
      'import { x } from "../capture";',
      'import { x } from "../capture/distill";',
      'import { x } from "@forkcast/core/capture";',
    ]) {
      expect(findDomainToCaptureImports(seeded(line)), line).toHaveLength(1);
    }
  });

  it("accepts a sibling domain import and a variable named capture", () => {
    expect(findDomainToCaptureImports(seeded('import { x } from "./units";'))).toEqual([]);
  });

  it("passes on packages/core/src/domain", () => {
    expect(findDomainToCaptureImports(listTsFiles("packages/core/src/domain"))).toEqual([]);
  });
});

describe("AI SDK boundary", () => {
  it("detects provider imports outside the adapter, including dynamic imports", () => {
    for (const text of [
      'import { generateText } from "ai";',
      'await import(\n"@ai-sdk/anthropic");',
      'export * from "openai";',
    ]) {
      expect(findMisplacedProviderImports(seeded(text))).toHaveLength(1);
      expect(
        findMisplacedProviderImports([
          { path: "apps/server/src/infra/adapters/ai/test.ts", content: text },
        ]),
      ).toEqual([]);
    }
    expect(findMisplacedProviderImports(seeded('// import {generateText} from "ai";'))).toEqual([]);
  });

  it("passes on application sources", () => {
    expect(
      findMisplacedProviderImports([
        ...listTsFiles("apps/server/src").filter((f) => !f.path.includes("/db/generated/")),
        ...listTsFiles("packages/core/src"),
      ]),
    ).toEqual([]);
  });
});
