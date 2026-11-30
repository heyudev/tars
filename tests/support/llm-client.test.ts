import { describe, expect, it } from "vitest";
import { z } from "zod";
import { OpenAICompatibleModelClient } from "../../src/support/llm/index.js";

const SampleSchema = z.object({
  outcome: z.enum(["escalate", "observe", "ignore"]),
  reason: z.string(),
});

describe("OpenAICompatibleModelClient", () => {
  it("parses structured JSON output, strips code fences, and retries transient 503", async () => {
    let calls = 0;
    const mockFetch: typeof fetch = async () => {
      calls += 1;
      if (calls === 1) {
        return new Response("busy", { status: 503, statusText: "Unavailable" });
      }
      return new Response(
        JSON.stringify({
          model: "gpt-4o-mini",
          choices: [
            {
              message: {
                content:
                  '```json\n{"outcome":"escalate","reason":"unanswered question"}\n```',
              },
            },
          ],
          usage: { prompt_tokens: 80, completion_tokens: 18 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };

    const client = new OpenAICompatibleModelClient({
      baseUrl: "https://example.invalid/v1/",
      apiKey: "test-key",
      triageModel: "gpt-4o-mini",
      decisionModel: "gpt-4o",
      maxRetries: 1,
      fetchImpl: mockFetch,
    });

    const res = await client.decideStructured({
      tier: "triage",
      messages: [{ role: "user", content: "hello" }],
      schema: SampleSchema,
      timeoutMs: 5_000,
    });

    expect(calls).toBe(2);
    expect(res.value).toEqual({
      outcome: "escalate",
      reason: "unanswered question",
    });
    expect(res.usage).toEqual({ inputTokens: 80, outputTokens: 18 });
  });

  it("rejects schema-invalid model outputs without silently accepting", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"outcome":"invalid_val"}' } }],
        }),
        { status: 200 },
      );

    const client = new OpenAICompatibleModelClient({
      baseUrl: "https://example.invalid/v1",
      apiKey: "test-key",
      triageModel: "triage-m",
      decisionModel: "decision-m",
      maxRetries: 0,
      fetchImpl: mockFetch,
    });

    await expect(
      client.decideStructured({
        tier: "triage",
        messages: [{ role: "user", content: "hi" }],
        schema: SampleSchema,
        timeoutMs: 5_000,
      }),
    ).rejects.toThrow();
  });

  it("streams text deltas from OpenAI-compatible SSE responses", async () => {
    const encoder = new TextEncoder();
    const sseBody = [
      'data: {"choices":[{"delta":{"content":"先检查 "}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"Redis 内存上限。"}}]}\n\n',
      "data: [DONE]\n\n",
    ].join("");

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(sseBody));
        controller.close();
      },
    });

    const client = new OpenAICompatibleModelClient({
      baseUrl: "https://example.invalid/v1",
      apiKey: "test-key",
      triageModel: "triage-m",
      decisionModel: "decision-m",
      fetchImpl: async () => new Response(stream, { status: 200 }),
    });

    const chunks: string[] = [];
    for await (const delta of client.generateStream({
      tier: "decision",
      messages: [{ role: "user", content: "analyze" }],
      timeoutMs: 5_000,
    })) {
      chunks.push(delta);
    }

    expect(chunks.join("")).toBe("先检查 Redis 内存上限。");
  });
});
