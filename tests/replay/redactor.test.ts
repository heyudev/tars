import { describe, expect, it } from "vitest";
import type { UnifiedEvent } from "../../src/core/index.js";
import {
  exportRedactedEventsToJsonl,
  parseEventsFromJsonl,
} from "../../src/replay/index.js";

describe("EventRedactor", () => {
  it("strips original IDs, names, emails, phones, tokens, URLs, rawPayload, and custom terms consistently", () => {
    const events: UnifiedEvent[] = [
      {
        eventId: "evt_real_1",
        kind: "message.received",
        occurredAtMs: 1_700_000_000_000,
        scope: {
          workspaceId: "tenant_secret_corp",
          channel: "feishu",
          chatId: "oc_real_warroom_888",
          threadId: "omt_real_thread_1",
        },
        actor: {
          id: "ou_zhangsan_1234",
          kind: "user",
          displayName: "张三",
        },
        messageId: "om_real_msg_1",
        text: "请联系 张三 (zhangsan@secretcorp.com / 13812345678)，文档在 https://internal.secretcorp.com/doc/42，密钥 sk-live-abcdef1234567890，同时抄送 ou_zhangsan_1234，项目 ProjectApollo",
        rawPayload: { secretHeader: "must_never_leak" },
      },
      {
        eventId: "evt_real_2",
        kind: "message.received",
        occurredAtMs: 1_700_000_005_000,
        scope: {
          workspaceId: "tenant_secret_corp",
          channel: "feishu",
          chatId: "oc_real_warroom_888",
          threadId: "omt_real_thread_1",
        },
        actor: {
          id: "ou_zhangsan_1234",
          kind: "user",
          displayName: "张三",
        },
        messageId: "om_real_msg_2",
        text: "再次贴一下 https://internal.secretcorp.com/doc/42",
      },
    ];

    const jsonl = exportRedactedEventsToJsonl(events, {
      sensitiveTerms: ["张三", "ProjectApollo"],
    });

    // Zero leakage assertions.
    for (const forbidden of [
      "tenant_secret_corp",
      "oc_real_warroom_888",
      "omt_real_thread_1",
      "ou_zhangsan_1234",
      "om_real_msg_1",
      "张三",
      "zhangsan@secretcorp.com",
      "13812345678",
      "internal.secretcorp.com",
      "sk-live-abcdef1234567890",
      "ProjectApollo",
      "must_never_leak",
    ]) {
      expect(jsonl).not.toContain(forbidden);
    }

    // Pseudonym consistency across events + JSONL round-trip.
    const parsed = parseEventsFromJsonl(jsonl);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]?.actor.id).toBe("user_001");
    expect(parsed[1]?.actor.id).toBe("user_001");
    expect(parsed[0]?.scope.chatId).toBe("chat_001");
    expect(parsed[1]?.scope.chatId).toBe("chat_001");
    expect(parsed[0]?.text).toContain("https://redacted.example/link_001");
    expect(parsed[1]?.text).toContain("https://redacted.example/link_001");
    expect(parsed[0]?.text).toContain("user_001");
    expect(parsed[0]?.rawPayload).toBeUndefined();
  });
});
