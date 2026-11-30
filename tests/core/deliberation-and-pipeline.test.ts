import { describe, expect, it, vi } from "vitest";
import {
  DeliberationEngine,
  PolicyConfigSchema,
  VirtualClock,
  ZiluPipeline,
  type ChannelAdapter,
  type ModelClient,
  type StreamSession,
  type UnifiedEvent,
} from "../../src/core/index.js";
import { SqliteEventStore } from "../../src/support/storage/index.js";

const policy = PolicyConfigSchema.parse({
  defaults: {
    mode: "live",
    debounce: { silenceWindowMs: 15_000, maxWaitMs: 60_000 },
    allowedActionTypes: ["reply_in_thread", "post_in_chat"],
  },
  chats: {
    oc_dev: {
      enabled: true,
      profiles: ["tech_support", "project_followup"],
      staticContext: { summary: "Backend on-call group" },
    },
  },
});

describe("DeliberationEngine fail-safe", () => {
  it("degrades to observe with zero actions when decision model fails or returns invalid schema", async () => {
    const brokenClient: ModelClient = {
      decideStructured: async () => {
        throw new Error("invalid schema: act missing actions");
      },
      generateStream: async function* () {
        yield "";
      },
    };
    const engine = new DeliberationEngine({ modelClient: brokenClient });
    const res = await engine.deliberate({
      windowKey: "ws_1:feishu:oc_dev:__main__",
      scope: { workspaceId: "ws_1", channel: "feishu", chatId: "oc_dev" },
      snapshotAtMs: 1_000,
      newEvents: [
        {
          eventId: "e1",
          kind: "message.received",
          occurredAtMs: 1_000,
          scope: { workspaceId: "ws_1", channel: "feishu", chatId: "oc_dev" },
          actor: { id: "ou_a", kind: "user" },
          messageId: "om_1",
          text: "Redis down",
        },
      ],
      recentContextEvents: [],
      triggeredByImmediate: false,
      policy: {
        chatId: "oc_dev",
        enabled: true,
        mode: "live",
        profiles: ["tech_support"],
        quietHours: null,
        debounce: { silenceWindowMs: 15_000, maxWaitMs: 60_000 },
        rateLimits: {
          threadCooldownMs: 60_000,
          maxProactivePerChatPerDay: 10,
          dailyTokenBudget: 100_000,
        },
        highPriorityKeywords: [],
        allowedActionTypes: ["reply_in_thread"],
        autoExecuteL2Types: [],
      },
    });

    expect(res.fallbackUsed).toBe(true);
    expect(res.output.decision).toBe("observe");
    expect(res.output.actions).toEqual([]);
  });
});

describe("ZiluPipeline end-to-end", () => {
  it("adds instant OnIt reaction for explicit @-mention and streams reply, while staying silent before proactive decision", async () => {
    const clock = new VirtualClock(10_000_000);
    const store = new SqliteEventStore({ dbPath: ":memory:", clock });
    const reactionsAdded: Array<{ messageId: string; emoji: string }> = [];
    const streamedTexts: string[] = [];
    const sentShortReplies: string[] = [];

    const channel: ChannelAdapter = {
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
      addReaction: async (messageId, emoji) => {
        reactionsAdded.push({ messageId, emoji });
      },
      sendAction: async (input) => {
        sentShortReplies.push(input.action.content);
        return { messageId: "om_short_1" };
      },
      openStreamSession: async (): Promise<StreamSession> => ({
        pushDelta: async () => {},
        finalize: async (finalText) => {
          streamedTexts.push(finalText);
          return { messageId: "om_stream_card_1" };
        },
        abort: async () => {},
      }),
    };

    const decideMock = vi.fn(async ({ tier, schema }) => {
      if (tier === "triage") {
        return {
          value: schema.parse({
            outcome: "escalate",
            reason: "unanswered technical issue",
            detectedSignals: ["question"],
            confidence: 0.9,
          }),
          model: "triage-model",
          usage: { inputTokens: 50, outputTokens: 15 },
        };
      }
      return {
        value: schema.parse({
          decision: "act",
          summary: "Give troubleshooting steps",
          assessment: {
            value: "High",
            responsibility: "In tech_support profile",
            contextSufficiency: "Partial — giving checklist",
            timing: "Ready",
            risk: "Low",
          },
          evidence: ["om_1"],
          actions: [
            {
              type: "reply_in_thread",
              level: "L1",
              target: "omt_1",
              deliveryStyle: "streaming_card",
              content: "建议先检查上游超时配置。",
            },
          ],
          revisitAfterSec: null,
        }),
        model: "decision-model",
        usage: { inputTokens: 200, outputTokens: 80 },
      };
    });

    const modelClient: ModelClient = {
      decideStructured: decideMock as ModelClient["decideStructured"],
      generateStream: async function* () {
        yield "建议先检查";
        yield "上游超时配置。";
      },
    };

    const pipeline = new ZiluPipeline({
      channel,
      eventStore: store,
      windowStore: store,
      outboxStore: store,
      modelClient,
      getPolicy: () => policy,
      clock,
    });

    try {
      // 1) Explicit @-mention -> instant OnIt reaction + immediate evaluation + streaming card.
      const summonEvt: UnifiedEvent = {
        eventId: "evt_summon",
        kind: "message.received",
        occurredAtMs: 10_000_000,
        scope: {
          workspaceId: "ws_1",
          channel: "feishu",
          chatId: "oc_dev",
          threadId: "omt_1",
        },
        actor: { id: "ou_alice", kind: "user" },
        messageId: "om_1",
        mentionsBot: true,
        text: "@Zilu 帮看下网关 504 怎么查",
      };

      await pipeline.handleEvent(summonEvt);
      await pipeline.ingestor.flushPending();
      expect(reactionsAdded).toEqual([{ messageId: "om_1", emoji: "OnIt" }]);

      const traces1 = await pipeline.processDueTasks();
      expect(traces1).toHaveLength(1);
      expect(traces1[0]?.triage.stage).toBe("fast_path");
      expect(traces1[0]?.actionResults[0]?.execution?.status).toBe("sent");
      expect(streamedTexts).toEqual(["建议先检查上游超时配置。"]);

      // 2) Proactive message (no @) in another thread -> NO upfront reaction before decision.
      const proactiveEvt: UnifiedEvent = {
        eventId: "evt_proactive",
        kind: "message.received",
        occurredAtMs: 10_010_000,
        scope: {
          workspaceId: "ws_1",
          channel: "feishu",
          chatId: "oc_dev",
          threadId: "omt_2",
        },
        actor: { id: "ou_bob", kind: "user" },
        messageId: "om_2",
        mentionsBot: false,
        text: "这个发布单谁来跟进？",
      };
      clock.setMs(10_010_000);
      await pipeline.handleEvent(proactiveEvt);
      await pipeline.ingestor.flushPending();
      // Still only the earlier explicit summon got an upfront reaction!
      expect(reactionsAdded).toHaveLength(1);

      // Advance past silenceWindowMs (15s) -> triage + deliberation runs.
      clock.setMs(10_025_000);
      const traces2 = await pipeline.processDueTasks();
      expect(traces2).toHaveLength(1);
      expect(traces2[0]?.triage.stage).toBe("triage_model");
      expect(traces2[0]?.actionResults[0]?.execution?.status).toBe("sent");
      expect(sentShortReplies).toEqual([]);
    } finally {
      store.close();
    }
  });
});
