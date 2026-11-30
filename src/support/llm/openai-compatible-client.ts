import type { ZodType, ZodTypeDef } from "zod";
import type {
  ModelClient,
  ModelMessage,
  StructuredModelResult,
  TokenUsage,
} from "../../core/index.js";

export type ReasoningEffort = "none" | "minimal" | "low" | "medium" | "high";

export interface OpenAICompatibleConfig {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly triageModel: string;
  readonly decisionModel: string;
  readonly reasoningEffort?: ReasoningEffort;
  readonly maxRetries?: number;
  readonly fetchImpl?: typeof fetch;
}

interface ChatCompletionResponse {
  readonly model?: string;
  readonly choices?: ReadonlyArray<{
    readonly message?: { readonly content?: string | null };
  }>;
  readonly usage?: {
    readonly prompt_tokens?: number;
    readonly completion_tokens?: number;
  };
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

function stripJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const match = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return match?.[1]?.trim() ?? trimmed;
}

/**
 * Model-agnostic OpenAI-compatible HTTP client using Node's built-in fetch.
 * Works with cloud providers and local servers (Ollama, vLLM, LiteLLM).
 */
export class OpenAICompatibleModelClient implements ModelClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly triageModel: string;
  private readonly decisionModel: string;
  private readonly reasoningEffort: ReasoningEffort | undefined;
  private readonly maxRetries: number;
  private readonly fetchImpl: typeof fetch;

  constructor(config: OpenAICompatibleConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    this.apiKey = config.apiKey;
    this.triageModel = config.triageModel;
    this.decisionModel = config.decisionModel;
    this.reasoningEffort = config.reasoningEffort;
    this.maxRetries = config.maxRetries ?? 1;
    this.fetchImpl = config.fetchImpl ?? globalThis.fetch;
  }

  private resolveModel(tier: "triage" | "decision"): string {
    return tier === "triage" ? this.triageModel : this.decisionModel;
  }

  async decideStructured<T>(input: {
    readonly tier: "triage" | "decision";
    readonly messages: readonly ModelMessage[];
    readonly schema: ZodType<T, ZodTypeDef, unknown>;
    readonly timeoutMs: number;
  }): Promise<StructuredModelResult<T>> {
    const model = this.resolveModel(input.tier);
    const deadlineMs = Date.now() + input.timeoutMs;
    let lastError: unknown;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const remainingMs = deadlineMs - Date.now();
      if (remainingMs <= 0) {
        throw new Error(`Model request exceeded deadline (${input.timeoutMs}ms)`);
      }

      try {
        const response = await this.fetchImpl(
          `${this.baseUrl}/chat/completions`,
          {
            method: "POST",
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${this.apiKey}`,
            },
            body: JSON.stringify({
              model,
              messages: input.messages,
              temperature: 0.1,
              max_tokens: 2048,
              response_format: { type: "json_object" },
              ...(this.reasoningEffort !== undefined
                ? { reasoning_effort: this.reasoningEffort }
                : {}),
            }),
            signal: AbortSignal.timeout(remainingMs),
          },
        );

        if (!response.ok) {
          const err = new Error(
            `Model API error (${response.status} ${response.statusText})`,
          );
          if (isRetryableStatus(response.status) && attempt < this.maxRetries) {
            lastError = err;
            continue;
          }
          throw err;
        }

        const body = (await response.json()) as ChatCompletionResponse;
        const content = body.choices?.[0]?.message?.content;
        if (typeof content !== "string" || !content.trim()) {
          throw new Error("Model returned empty message content");
        }

        const parsedJson: unknown = JSON.parse(stripJsonFence(content));
        const value = input.schema.parse(parsedJson);
        const usage: TokenUsage = {
          inputTokens: body.usage?.prompt_tokens ?? 0,
          outputTokens: body.usage?.completion_tokens ?? 0,
        };

        return {
          value,
          model: body.model ?? model,
          usage,
        };
      } catch (err) {
        lastError = err;
        const isAbort =
          err instanceof Error &&
          (err.name === "TimeoutError" || err.name === "AbortError");
        const isParseOrSchema =
          err instanceof SyntaxError ||
          (err instanceof Error && err.name === "ZodError");
        if (isAbort || isParseOrSchema || attempt >= this.maxRetries) {
          throw err;
        }
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error(String(lastError));
  }

  async *generateStream(input: {
    readonly tier: "triage" | "decision";
    readonly messages: readonly ModelMessage[];
    readonly timeoutMs: number;
  }): AsyncIterable<string> {
    const model = this.resolveModel(input.tier);
    const response = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: input.messages,
        stream: true,
        ...(this.reasoningEffort !== undefined
          ? { reasoning_effort: this.reasoningEffort }
          : {}),
      }),
      signal: AbortSignal.timeout(input.timeoutMs),
    });

    if (!response.ok || !response.body) {
      throw new Error(
        `Model streaming API error (${response.status} ${response.statusText})`,
      );
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith("data:")) continue;
          const payload = line.slice("data:".length).trim();
          if (payload === "[DONE]") return;
          try {
            const chunk = JSON.parse(payload) as {
              choices?: ReadonlyArray<{ delta?: { content?: string } }>;
            };
            const delta = chunk.choices?.[0]?.delta?.content;
            if (typeof delta === "string" && delta.length > 0) {
              yield delta;
            }
          } catch {
            // Skip malformed SSE frames rather than crashing mid-stream.
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  }
}
