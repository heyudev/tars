import { describe, expect, it, vi } from "vitest";
import {
  DeliberationEngine,
  PolicyConfigSchema,
  VirtualClock,
  TarsPipeline,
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
        replyMode: "quote",
        proactiveLevel: "balanced",
        onJoin: {
          backfillHistory: true,
          historyLimit: 50,
          historyLookbackHours: 72,
          onboardingCard: "dm_inviter",
        },
        memorySpaces: {
          ambientCollect: true,
          readableSpaces: ["default"],
          publishSpace: "default",
          defaultVisibility: "shared",
        },
        tools: {
          enabled: true,
          autoFetchFeishuLinks: true,
          privilegedUserOpenIds: [],
          autoExecuteL2Tools: [],
          confirmationTtlMs: 900_000,
        },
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

  it("recovers via one schema-repair attempt when the model first returns a ZodError", async () => {
    let calls = 0;
    const recoveringClient: ModelClient = {
      decideStructured: async ({ schema }) => {
        calls += 1;
        if (calls === 1) {
          const zodErr = new Error("missing actions");
          zodErr.name = "ZodError";
          throw zodErr;
        }
        return {
          value: schema.parse({
            decision: "act",
            summary: "Ask for owner",
            assessment: {
              value: "High",
              responsibility: "project_followup",
              contextSufficiency: "Sufficient",
              timing: "Ready",
              risk: "Low",
            },
            evidence: ["om_1"],
            actions: [
              {
                type: "reply_in_thread",
                level: "L1",
                target: "oc_dev",
                deliveryStyle: "short_reply",
                content: "这项灰度回滚验证还没人认领，方便确认下负责人吗？",
              },
            ],
          }),
          model: "small-model",
          usage: { inputTokens: 100, outputTokens: 50 },
        };
      },
      generateStream: async function* () {
        yield "";
      },
    };
    const engine = new DeliberationEngine({ modelClient: recoveringClient });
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
          text: "灰度回滚验证还没定负责人，谁来跟一下？",
        },
      ],
      recentContextEvents: [],
      triggeredByImmediate: false,
      policy: {
        chatId: "oc_dev",
        enabled: true,
        mode: "live",
        replyMode: "quote",
        proactiveLevel: "balanced",
        onJoin: {
          backfillHistory: true,
          historyLimit: 50,
          historyLookbackHours: 72,
          onboardingCard: "dm_inviter",
        },
        memorySpaces: {
          ambientCollect: true,
          readableSpaces: ["default"],
          publishSpace: "default",
          defaultVisibility: "shared",
        },
        tools: {
          enabled: true,
          autoFetchFeishuLinks: true,
          privilegedUserOpenIds: [],
          autoExecuteL2Tools: [],
          confirmationTtlMs: 900_000,
        },
        profiles: ["project_followup"],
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

    expect(calls).toBe(2);
    expect(res.fallbackUsed).toBe(false);
    expect(res.output.decision).toBe("act");
    expect(res.output.actions).toHaveLength(1);
  });
});

describe("TarsPipeline end-to-end", () => {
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

    const pipeline = new TarsPipeline({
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
        text: "@Tars 帮看下网关 504 怎么查",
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

  it("respects replyMode quote (main chat quote, existing thread stays in thread) and thread override", async () => {
    const clock = new VirtualClock(20_000_000);
    const store = new SqliteEventStore({ dbPath: ":memory:", clock });
    const streamCalls: Array<{
      chatId: string;
      threadId?: string | undefined;
      replyToMessageId?: string | undefined;
      replyInThread?: boolean | undefined;
    }> = [];

    const replyModePolicy = PolicyConfigSchema.parse({
      defaults: {
        mode: "live",
        replyMode: "quote",
        debounce: { silenceWindowMs: 5_000, maxWaitMs: 30_000 },
        allowedActionTypes: ["reply_in_thread", "post_in_chat"],
      },
      chats: {
        oc_quote_group: {
          enabled: true,
          profiles: ["tech_support"],
        },
        oc_thread_group: {
          enabled: true,
          replyMode: "thread",
          profiles: ["tech_support"],
        },
      },
    });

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
      addReaction: async () => {},
      sendAction: async () => ({ messageId: "om_short" }),
      openStreamSession: async (input): Promise<StreamSession> => {
        streamCalls.push({
          chatId: input.scope.chatId,
          threadId: input.scope.threadId,
          replyToMessageId: input.replyToMessageId,
          replyInThread: input.replyInThread,
        });
        return {
          pushDelta: async () => {},
          finalize: async () => ({ messageId: `om_stream_${streamCalls.length}` }),
          abort: async () => {},
        };
      },
    };

    const modelClient: ModelClient = {
      decideStructured: async () => {
        throw new Error("fastStreamDirectSummons should bypass structured calls");
      },
      generateStream: async function* () {
        yield "收到，这里直接给出答复。";
      },
    };

    const pipeline = new TarsPipeline({
      channel,
      eventStore: store,
      windowStore: store,
      outboxStore: store,
      modelClient,
      getPolicy: () => replyModePolicy,
      clock,
      fastStreamDirectSummons: true,
    });

    try {
      // 1) Main chat message in quote-mode group -> replyInThread: false
      await pipeline.handleEvent({
        eventId: "evt_rm_1",
        kind: "message.received",
        occurredAtMs: 20_000_000,
        scope: { workspaceId: "ws_1", channel: "feishu", chatId: "oc_quote_group" },
        actor: { id: "ou_u1", kind: "user" },
        messageId: "om_main_1",
        mentionsBot: true,
        text: "@Tars 主群提问",
      });

      // 2) Existing thread message in quote-mode group -> replyInThread: true
      await pipeline.handleEvent({
        eventId: "evt_rm_2",
        kind: "message.received",
        occurredAtMs: 20_001_000,
        scope: {
          workspaceId: "ws_1",
          channel: "feishu",
          chatId: "oc_quote_group",
          threadId: "omt_existing",
        },
        actor: { id: "ou_u1", kind: "user" },
        messageId: "om_thread_1",
        mentionsBot: true,
        text: "@Tars 话题内追问",
      });

      // 3) Main chat message in thread-mode group -> replyInThread: true
      await pipeline.handleEvent({
        eventId: "evt_rm_3",
        kind: "message.received",
        occurredAtMs: 20_002_000,
        scope: { workspaceId: "ws_1", channel: "feishu", chatId: "oc_thread_group" },
        actor: { id: "ou_u1", kind: "user" },
        messageId: "om_main_2",
        mentionsBot: true,
        text: "@Tars 强制话题群提问",
      });

      await pipeline.ingestor.flushPending();
      clock.setMs(20_003_000);
      await pipeline.processDueTasks();

      expect(streamCalls).toEqual([
        {
          chatId: "oc_quote_group",
          threadId: undefined,
          replyToMessageId: "om_main_1",
          replyInThread: false,
        },
        {
          chatId: "oc_quote_group",
          threadId: "omt_existing",
          replyToMessageId: "om_thread_1",
          replyInThread: true,
        },
        {
          chatId: "oc_thread_group",
          threadId: undefined,
          replyToMessageId: "om_main_2",
          replyInThread: true,
        },
      ]);

      // 4) Second explicit @-mention in the same main chat must NOT be blocked by
      // duplicate_suppression, and outbox stores the actual streamed text (not placeholder).
      await pipeline.handleEvent({
        eventId: "evt_rm_4",
        kind: "message.received",
        occurredAtMs: 20_010_000,
        scope: { workspaceId: "ws_1", channel: "feishu", chatId: "oc_quote_group" },
        actor: { id: "ou_u1", kind: "user" },
        messageId: "om_main_repeat",
        mentionsBot: true,
        text: "@Tars 主群再问一次",
      });
      await pipeline.ingestor.flushPending();
      clock.setMs(20_011_000);
      const repeatTraces = await pipeline.processDueTasks();
      expect(repeatTraces[0]?.actionResults[0]?.verdict.outcome).toBe("allow");
      expect(repeatTraces[0]?.actionResults[0]?.execution?.status).toBe("sent");

      const sentActions = await store.listRecentSentActions(
        { workspaceId: "ws_1", channel: "feishu", chatId: "oc_quote_group" },
        5,
      );
      expect(sentActions).toHaveLength(2);
      expect(sentActions[0]?.content).toBe("收到，这里直接给出答复。");
    } finally {
      store.close();
    }
  });

  it("silently backfills history on bot.added, posts group onboarding card with dynamic bot name, and allows any member to trigger summary", async () => {
    const clock = new VirtualClock(30_000_000);
    const store = new SqliteEventStore({ dbPath: ":memory:", clock });
    const onboardingCards: Array<{
      targetKind: "chat" | "dm";
      targetId: string;
      chatId: string;
      botName?: string | undefined;
      historyCount: number;
    }> = [];
    const summaryStreams: Array<{ chatId: string; text: string }> = [];
    const fetchCalls: string[] = [];

    const joinPolicy = PolicyConfigSchema.parse({
      defaults: {
        mode: "live",
        onJoin: {
          backfillHistory: true,
          historyLimit: 20,
          historyLookbackHours: 72,
        },
      },
      chats: {
        oc_joined: {
          name: "Backend Release",
          enabled: true,
          profiles: ["project_followup", "tech_support"],
        },
      },
    });

    const channel: ChannelAdapter = {
      kind: "feishu",
      getCapabilities: () => ({
        groupAllMessages: true,
        threads: true,
        reactions: true,
        interactiveCards: true,
        streamingCard: true,
      }),
      getBotDisplayName: () => "TeamBot",
      start: async () => {},
      stop: async () => {},
      sendAction: async () => ({ messageId: "om_short" }),
      fetchRecentHistory: async ({ scope }) => {
        fetchCalls.push(scope.chatId);
        return [
          {
            eventId: "feishu:history:om_old_1",
            kind: "message.received",
            occurredAtMs: 29_900_000,
            scope,
            actor: { id: "ou_dev1", kind: "user" },
            messageId: "om_old_1",
            text: "本周发版回滚脚本谁来验证？",
          },
          {
            eventId: "feishu:history:om_old_2",
            kind: "message.received",
            occurredAtMs: 29_950_000,
            scope: { ...scope, threadId: "omt_old" },
            actor: { id: "ou_dev2", kind: "user" },
            messageId: "om_old_2",
            text: "目前还没定负责人",
          },
        ];
      },
      sendOnboardingCard: async (input) => {
        onboardingCards.push({
          targetKind: input.targetKind,
          targetId: input.targetId,
          chatId: input.scope.chatId,
          botName: input.botName,
          historyCount: input.historyCount,
        });
        return { messageId: "om_onboard_1" };
      },
      openStreamSession: async (input): Promise<StreamSession> => ({
        pushDelta: async () => {},
        finalize: async (finalText) => {
          summaryStreams.push({ chatId: input.scope.chatId, text: finalText });
          return { messageId: "om_summary_card_1" };
        },
        abort: async () => {},
      }),
    };

    const modelClient: ModelClient = {
      decideStructured: async () => {
        throw new Error("should not run proactive deliberation on bot join");
      },
      generateStream: async function* ({ messages }) {
        const sysMsg = messages[0]?.content ?? "";
        const userMsg = messages[messages.length - 1]?.content ?? "";
        expect(sysMsg).toContain("TeamBot");
        expect(sysMsg).not.toContain("Tars");
        expect(userMsg).toContain("本周发版回滚脚本谁来验证？");
        expect(userMsg).toContain("目前还没定负责人");
        yield "## 近期未闭环事项\n- 发版回滚脚本尚待确认负责人。";
      },
    };

    const pipeline = new TarsPipeline({
      channel,
      eventStore: store,
      windowStore: store,
      outboxStore: store,
      modelClient,
      getPolicy: () => joinPolicy,
      clock,
    });

    try {
      // 1) Unlisted chat join -> no backfill, no onboarding card.
      await pipeline.handleEvent({
        eventId: "evt_join_unlisted",
        kind: "bot.added",
        occurredAtMs: 30_000_000,
        scope: { workspaceId: "ws_1", channel: "feishu", chatId: "oc_unlisted" },
        actor: { id: "ou_inviter", kind: "user" },
        text: "Unlisted Group",
      });
      await pipeline.ingestor.flushPending();
      expect(fetchCalls).toEqual([]);
      expect(onboardingCards).toEqual([]);

      // 2) Enabled chat join -> silent backfill + compact group onboarding card (default "chat").
      await pipeline.handleEvent({
        eventId: "evt_join_enabled",
        kind: "bot.added",
        occurredAtMs: 30_001_000,
        scope: { workspaceId: "ws_1", channel: "feishu", chatId: "oc_joined" },
        actor: { id: "ou_inviter", kind: "user" },
        text: "Backend Release",
      });
      await pipeline.ingestor.flushPending();

      expect(fetchCalls).toEqual(["oc_joined"]);
      expect(onboardingCards).toEqual([
        {
          targetKind: "chat",
          targetId: "oc_joined",
          chatId: "oc_joined",
          botName: "TeamBot",
          historyCount: 2,
        },
      ]);
      // Zero proactive tasks scheduled!
      expect(await pipeline.processDueTasks()).toEqual([]);
      expect(summaryStreams).toEqual([]);

      // 3) Any other group member (NOT just the inviter) clicks opt-in button in group ->
      // instant Toast ack + streamed summary directly in group.
      const clickRes = await pipeline.handleEvent({
        eventId: "evt_card_click_1",
        kind: "card.action",
        occurredAtMs: 30_002_000,
        scope: { workspaceId: "ws_1", channel: "feishu", chatId: "oc_joined" },
        actor: { id: "ou_other_member", kind: "user" },
        messageId: "om_onboard_1",
        cardActionKey: "onboarding_summarize",
        cardActionValue: {
          action: "onboarding_summarize",
          target_chat_id: "oc_joined",
        },
      });
      expect(clickRes.ack?.toast?.content).toContain("正在基于近期群记录梳理");

      await pipeline.ingestor.flushPending();
      expect(summaryStreams).toEqual([
        {
          chatId: "oc_joined",
          text: "## 近期未闭环事项\n- 发版回滚脚本尚待确认负责人。",
        },
      ]);
    } finally {
      store.close();
    }
  });
});
