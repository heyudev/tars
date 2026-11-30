import crypto from "node:crypto";
import fs from "node:fs";
import {
  PolicyConfigSchema,
  type PolicyConfig,
} from "../../core/index.js";

export interface LoadedPolicySnapshot {
  readonly config: PolicyConfig;
  readonly sha256: string;
  readonly sourcePath: string;
  readonly loadedAtMs: number;
}

/**
 * Loads, validates, and hashes an external declarative policy JSON file.
 */
export function loadPolicyFromFile(
  filePath: string,
  nowMs: number = Date.now(),
): LoadedPolicySnapshot {
  const raw = fs.readFileSync(filePath, "utf8");
  const parsedJson: unknown = JSON.parse(raw);
  const config = PolicyConfigSchema.parse(parsedJson);
  const sha256 = crypto.createHash("sha256").update(raw, "utf8").digest("hex");

  return {
    config,
    sha256,
    sourcePath: filePath,
    loadedAtMs: nowMs,
  };
}
