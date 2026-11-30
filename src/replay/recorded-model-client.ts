import type { ZodType, ZodTypeDef } from "zod";
import type {
  ModelClient,
  ModelMessage,
  StructuredModelResult,
  TokenUsage,
} from "../core/index.js";

export interface RecordedResponseEntry {
  readonly tier: "triage" | "decision";
  readonly model?: string;
  readonly payload: unknown;
  readonly usage?: TokenUsage;
  readonly streamChunks?: readonly string[];
}

/**
 * Deterministic ModelClient for recorded regression replay.
 * Replays saved triage & decision outputs in exact sequence without network calls.
 */
export class RecordedModelClient implements ModelClient {
  private readonly queues: {
    triage: RecordedResponseEntry[];
    decision: RecordedResponseEntry[];
  };
  private lastStreamChunks: readonly string[] | undefined;

  constructor(entries: readonly RecordedResponseEntry[]) {
    this.queues = {
      triage: entries.filter((e) => e.tier === "triage"),
      decision: entries.filter((e) => e.tier === "decision"),
    };
  }

  async decideStructured<T>(input: {
    readonly tier: "triage" | "decision";
    readonly messages: readonly ModelMessage[];
    readonly schema: ZodType<T, ZodTypeDef, unknown>;
    readonly timeoutMs: number;
  }): Promise<StructuredModelResult<T>> {
    const next = this.queues[input.tier].shift();
    if (!next) {
      throw new Error(
        `RecordedModelClient exhausted for tier "${input.tier}"`,
      );
    }
    this.lastStreamChunks = next.streamChunks;
    const value = input.schema.parse(next.payload);
    return {
      value,
      model: next.model ?? `recorded-${input.tier}`,
      usage: next.usage ?? { inputTokens: 0, outputTokens: 0 },
    };
  }

  async *generateStream(_input: {
    readonly tier: "triage" | "decision";
    readonly messages: readonly ModelMessage[];
    readonly timeoutMs: number;
  }): AsyncIterable<string> {
    const chunks = this.lastStreamChunks ?? [];
    for (const chunk of chunks) {
      yield chunk;
    }
  }
}
