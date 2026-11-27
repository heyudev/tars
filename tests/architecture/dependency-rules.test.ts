import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { checkCoreDependencies } from "../../scripts/check-dependencies.mjs";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);

describe("architecture dependency boundaries", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function createFixture(files: Record<string, string>): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zilu-dep-check-"));
    tempDirs.push(dir);
    for (const [relPath, content] of Object.entries(files)) {
      const fullPath = path.join(dir, relPath);
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, content, "utf8");
    }
    return dir;
  }

  it("passes with zero violations on the real src/core directory", () => {
    const violations = checkCoreDependencies(repoRoot);
    expect(violations).toEqual([]);
  });

  it("blocks src/core from importing Feishu SDK directly", () => {
    const root = createFixture({
      "src/core/bad-feishu.ts":
        'import * as lark from "@larksuiteoapi/node-sdk";\nexport const client = lark;\n',
    });
    const violations = checkCoreDependencies(root);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.specifier).toBe("@larksuiteoapi/node-sdk");
  });

  it("blocks src/core from importing internal channel adapters via relative path", () => {
    const root = createFixture({
      "src/core/sub/bad-adapter.ts":
        'import { FEISHU_BASELINE_CAPABILITIES } from "../../adapters/feishu/index.js";\nexport const cap = FEISHU_BASELINE_CAPABILITIES;\n',
    });
    const violations = checkCoreDependencies(root);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.reason).toContain("src/adapters/");
  });

  it("blocks dynamic import() and require() of LLM or storage drivers in src/core", () => {
    const root = createFixture({
      "src/core/bad-dynamic.ts": [
        'import { DatabaseSync } from "node:sqlite";',
        'export async function run() { return import("openai"); }',
        'export const db = require("better-sqlite3");',
        "export const sqlite = DatabaseSync;",
      ].join("\n"),
    });
    const violations = checkCoreDependencies(root);
    expect(violations.map((v: { specifier: string }) => v.specifier)).toEqual([
      "node:sqlite",
      "openai",
      "better-sqlite3",
    ]);
  });
});
