import { describe, expect, it } from "vitest";
import {
  buildCardKitStreamingSchema,
  closeIncompleteMarkdown,
  FeishuStreamingCardSession,
  type FeishuCardKitTransport,
} from "../../src/adapters/feishu/index.js";
import { VirtualClock } from "../../src/core/index.js";

describe("closeIncompleteMarkdown", () => {
  it("closes unclosed code fences, inline code, and bold markers during streaming", () => {
    expect(closeIncompleteMarkdown("```ts\nconst x = 1;")).toBe(
      "```ts\nconst x = 1;\n```",
    );
    expect(closeIncompleteMarkdown("检查 `redis.conf")).toBe(
      "检查 `redis.conf`",
    );
    expect(closeIncompleteMarkdown("重点：**先看日志")).toBe(
      "重点：**先看日志**",
    );
    expect(closeIncompleteMarkdown("完整 **加粗** 和 `code`")).toBe(
      "完整 **加粗** 和 `code`",
    );
  });
});

describe("FeishuStreamingCardSession", () => {
  it("throttles rapid token deltas to minIntervalMs with strictly increasing sequences", async () => {
    const clock = new VirtualClock(1_000);
    const updates: Array<{ content: string; sequence: number }> = [];
    let closedPayload: {
      sequence: number;
      finalContent: string;
      attachFeedbackBar: boolean;
    } | null = null;

    const transport: FeishuCardKitTransport = {
      createStreamingCard: async () => ({ cardId: "card_123" }),
      sendCardMessage: async () => ({ messageId: "om_card_msg_1" }),
      updateElementContent: async ({ content, sequence }) => {
        updates.push({ content, sequence });
      },
      closeStreaming: async ({ sequence, finalContent, attachFeedbackBar }) => {
        closedPayload = { sequence, finalContent, attachFeedbackBar };
      },
    };

    const session = new FeishuStreamingCardSession({
      transport,
      actionId: "act_stream_1",
      chatId: "oc_dev",
      replyToMessageId: "om_origin",
      replyInThread: true,
      clock,
      minIntervalMs: 180,
    });

    await session.open();

    // Push 20 rapid tokens at 10ms intervals (200ms total): should flush only once before finalize!
    for (let i = 0; i < 20; i++) {
      clock.advanceByMs(10);
      await session.pushDelta(i === 0 ? "**排查" : `字${i}`);
    }

    expect(updates.length).toBe(1);
    // Intermediate frame must have balanced bold markdown!
    expect(updates[0]?.content.endsWith("**")).toBe(true);
    expect(updates[0]?.sequence).toBe(1);

    const res = await session.finalize("**排查完成**", {
      attachFeedbackBar: true,
    });
    expect(res.messageId).toBe("om_card_msg_1");
    expect(updates.map((u) => u.sequence)).toEqual([1, 2]);
    expect(closedPayload).toEqual({
      sequence: 3,
      finalContent: "**排查完成**",
      attachFeedbackBar: true,
    });

    const schema = buildCardKitStreamingSchema({
      elementId: "zilu_md_body",
      content: "**排查完成**",
      streamingMode: false,
      attachFeedbackBar: true,
      actionId: "act_stream_1",
    });
    expect(schema.schema).toBe("2.0");
    expect((schema.config as Record<string, unknown>).update_multi).toBe(true);
    const elements = (schema.body as { elements: Array<Record<string, unknown>> })
      .elements;
    expect(elements[1]?.tag).toBe("column_set");
    expect(JSON.stringify(elements[1])).toContain('"behaviors"');
    expect(JSON.stringify(elements[1])).not.toContain('"tag":"action"');
  });
});
