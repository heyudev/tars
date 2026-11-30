import type { ZodType, ZodTypeDef } from "zod";

export interface ModelMessage {
  readonly role: "system" | "user" | "assistant";
  readonly content: string;
}

export interface TokenUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
}

export interface StructuredModelResult<T> {
  readonly value: T;
  readonly model: string;
  readonly usage: TokenUsage;
}

export interface ModelClient {
  decideStructured<T>(input: {
    readonly tier: "triage" | "decision";
    readonly messages: readonly ModelMessage[];
    readonly schema: ZodType<T, ZodTypeDef, unknown>;
    readonly timeoutMs: number;
  }): Promise<StructuredModelResult<T>>;

  generateStream(input: {
    readonly tier: "triage" | "decision";
    readonly messages: readonly ModelMessage[];
    readonly timeoutMs: number;
  }): AsyncIterable<string>;
}
