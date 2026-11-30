import { describe, expect, it, vi } from "vitest";
import {
  ActionExecutor,
  VirtualClock,
  type ChannelAdapter,
  type ModelClient,
  type ProposedAction,
  type Scope,
  type StreamSession,
} from "../../src/core/index.js";
import { SqliteEventStore } from "../../src/support/storage/index.js";

const scope: Scope = {
  workspaceId: "ws_1",
  channel: "feishu",
  chatId: "oc_dev",
  threadId: "omt_1",
};

const l1Action: ProposedAction = {
  type: "reply_in_thread",
  level: "L1",
  target: "omt_1",
  deliveryStyle: "short_reply",
  content: "这个报错通常是连接池耗尽导致的。",
  itemRef: null,
};

function makeChannel(
  overrides: Partial<ChannelAdapter> = {},
): ChannelAdapter {
  return {
    kind: "feishu",
    getCapabilities: () => ({
      groupAllMessages: true,
      threads: true,
      reactions: true,
      interactiveCards: true,
      streamingCard: true,
    }),
    start: async () => {},
    stop: async () => {},
    sendAction: async () => ({ messageId: "om_sent_1" }),
    ...overrides,
  };
}

describe("ActionExecutor", () => {
  it("cancels stale proactive drafts when a newer message arrives before send (Pre-send Freshness Check)", async () => {
    const clock = new VirtualClock(1_000_000);
    const store = new SqliteEventStore({ dbPath: ":memory:", clock });
    const sendSpy = vi.fn(async () => ({ messageId: "om_should_not_send" }));

    try {
      // Human posts "Fixed!" at 1_005_000 — AFTER the evaluation snapshot (1_000_000).
      await store.recordEventIfNew({
        eventId: "evt_resolved",
        kind: "message.received",
        occurredAtMs: 1_005_000,
        scope,
        actor: { id: "ou_bob", kind: "user" },
        messageId: "om_bob",
        text: "已经定位解决了",
      });

      const executor = new ActionExecutor({
        channel: makeChannel({ sendAction: sendSpy }),
        eventStore: store,
        outboxStore: store,
        clock,
      });

      const res = await executor.execute({
        scope,
        action: l1Action,
        effectiveDeliveryStyle: "short_reply",
        snapshotAtMs: 1_000_000,
        triggeredByImmediate: false,
      });

      expect(res.status).toBe("cancelled");
      expect(res.reason).toBe("stale_context_new_messages");
      expect(sendSpy).not.toHaveBeenCalled();

      const stored = await store.getAction(res.actionId);
      expect(stored?.status).toBe("cancelled");
    } finally {
      store.close();
    }
  });

  it("retries ambiguous timeouts with identical idempotencyKey and marks unknown once exhausted", async () => {
    const clock = new VirtualClock(2_000_000);
    const store = new SqliteEventStore({ dbPath: ":memory:", clock });
    const keysSeen: string[] = [];

    try {
      // Case 1: first call times out, second succeeds with exact same idempotencyKey.
      let attempt = 0;
      const executor1 = new ActionExecutor({
        channel: makeChannel({
          sendAction: async (input) => {
            keysSeen.push(input.idempotencyKey);
            attempt += 1;
            if (attempt === 1) throw new Error("request timeout");
            return { messageId: "om_ok_2" };
          },
        }),
        eventStore: store,
        outboxStore: store,
        clock,
        maxSendRetries: 1,
        idFactory: () => "11111111-1111-4111-8111-111111111111",
      });

      const r1 = await executor1.execute({
        scope,
        action: l1Action,
        effectiveDeliveryStyle: "short_reply",
        snapshotAtMs: 2_000_000,
        triggeredByImmediate: true,
      });

      expect(r1.status).toBe("sent");
      expect(r1.externalMessageId).toBe("om_ok_2");
      expect(keysSeen).toEqual([
        "11111111-1111-4111-8111-111111111111",
        "11111111-1111-4111-8111-111111111111",
      ]);

      // Case 2: persistent timeouts exhaust retries -> status becomes "unknown".
      const executor2 = new ActionExecutor({
        channel: makeChannel({
          sendAction: async () => {
            throw new Error("socket hang up");
          },
        }),
        eventStore: store,
        outboxStore: store,
        clock,
        maxSendRetries: 1,
        idFactory: () => "22222222-2222-4222-8222-222222222222",
      });

      const r2 = await executor2.execute({
        scope,
        action: l1Action,
        effectiveDeliveryStyle: "short_reply",
        snapshotAtMs: 2_000_000,
        triggeredByImmediate: true,
      });

      expect(r2.status).toBe("unknown");
      expect((await store.getAction(r2.actionId))?.status).toBe("unknown");
    } finally {
      store.close();
    }
  });

  it("streams chunks through StreamSession and aborts cleanly on mid-stream error", async () => {
    const clock = new VirtualClock(3_000_000);
    const store = new SqliteEventStore({ dbPath: ":memory:", clock });
    const deltas: string[] = [];
    let finalizedText = "";
    let abortedReason = "";

    const makeSession = (): StreamSession => ({
      pushDelta: async (chunk) => {
        deltas.push(chunk);
      },
      finalize: async (finalText) => {
        finalizedText = finalText;
        return { messageId: "om_stream_1" };
      },
      abort: async (reason) => {
        abortedReason = reason;
      },
    });

    const streamModel: ModelClient = {
      decideStructured: async () => {
        throw new Error("unused");
      },
      generateStream: async function* () {
        yield "第一步：";
        yield "查看连接数。";
      },
    };

    try {
      const executor = new ActionExecutor({
        channel: makeChannel({ openStreamSession: async () => makeSession() }),
        eventStore: store,
        outboxStore: store,
        modelClient: streamModel,
        clock,
      });

      const ok = await executor.execute({
        scope,
        action: { ...l1Action, deliveryStyle: "streaming_card" },
        effectiveDeliveryStyle: "streaming_card",
        snapshotAtMs: 3_000_000,
        triggeredByImmediate: true,
        streamMessages: [{ role: "user", content: "help" }],
      });

      expect(ok.status).toBe("sent");
      expect(deltas).toEqual(["第一步：", "查看连接数。"]);
      expect(finalizedText).toBe("第一步：查看连接数。");

      // Mid-stream failure must invoke session.abort and mark failed.
      const brokenModel: ModelClient = {
        decideStructured: async () => {
          throw new Error("unused");
        },
        generateStream: async function* () {
          yield "partial ";
          throw new Error("stream dropped");
        },
      };
      const failingExec = new ActionExecutor({
        channel: makeChannel({ openStreamSession: async () => makeSession() }),
        eventStore: store,
        outboxStore: store,
        modelClient: brokenModel,
        clock,
      });
      const failRes = await failingExec.execute({
        scope,
        action: { ...l1Action, deliveryStyle: "streaming_card" },
        effectiveDeliveryStyle: "streaming_card",
        snapshotAtMs: 3_000_000,
        triggeredByImmediate: true,
        streamMessages: [{ role: "user", content: "help" }],
      });
      expect(failRes.status).toBe("failed");
      expect(abortedReason).toContain("stream dropped");
    } finally {
      store.close();
    }
  });
});
