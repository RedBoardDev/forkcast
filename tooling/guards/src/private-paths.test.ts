import { describe, expect, it } from "vitest";
import { findPrivatePathViolations, loadForbiddenNames } from "./private-paths";
import { listRepoFiles, readSourceFiles } from "./repo";

describe("private-path guard", () => {
  it("fails on a seeded absolute home path", () => {
    const seeded = {
      path: "docs/x.md",
      content: `see ${["", "Users", "someone", "project"].join("/")}\n`,
    };
    expect(findPrivatePathViolations([seeded], [])).toEqual([
      { path: "docs/x.md", line: 1, rule: "home-path" },
    ]);
  });

  it("fails on a seeded private name, ignoring case and word boundaries", () => {
    const name = ["sec", "ret", "proj"].join("");
    const seeded = {
      path: "a.md",
      content: `ok line\nuses ${name.toUpperCase()} here\nnot${name}s\n`,
    };
    const violations = findPrivatePathViolations([seeded], [name]);
    expect(violations).toEqual([{ path: "a.md", line: 2, rule: "private-name" }]);
  });

  it("accepts a placeholder path", () => {
    const clean = { path: "a.md", content: "path: /Users/<name>/project\n" };
    expect(findPrivatePathViolations([clean], [])).toEqual([]);
  });

  it("passes on the whole tree (tracked and untracked, minus ignored)", () => {
    const files = readSourceFiles(listRepoFiles());
    expect(findPrivatePathViolations(files, loadForbiddenNames())).toEqual([]);
  });
});
