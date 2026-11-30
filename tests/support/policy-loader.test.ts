import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { resolveEffectiveChatPolicy } from "../../src/core/index.js";
import { loadPolicyFromFile } from "../../src/support/config/index.js";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);

describe("loadPolicyFromFile", () => {
  it("loads and hashes config/policy.example.json and enforces allowlist defaults", () => {
    const snapshot = loadPolicyFromFile(
      path.join(repoRoot, "config", "policy.example.json"),
      1_700_000_000_000,
    );

    expect(snapshot.sha256).toMatch(/^[0-9a-f]{64}$/);
    const listed = resolveEffectiveChatPolicy(
      snapshot.config,
      "oc_example_project_group",
    );
    expect(listed.enabled).toBe(true);
    expect(listed.mode).toBe("live");
    expect(listed.staticContext?.members).toHaveLength(2);
    expect(listed.autoExecuteL2Types).toEqual([]);

    const unlisted = resolveEffectiveChatPolicy(snapshot.config, "oc_random");
    expect(unlisted.enabled).toBe(false);
    expect(unlisted.mode).toBe("off");
  });
});
