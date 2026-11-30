import { describe, expect, it } from "vitest";
import {
  computeTextSimilarity,
  PolicyConfigSchema,
  PolicyGate,
  resolveEffectiveChatPolicy,
  VirtualClock,
  type ChannelCapabilities,
  type ProposedAction,
  type Scope,
} from "../../src/core/index.js";
import { SqliteEventStore } from "../../src/support/storage/index.js";

const scope: Scope = {
  workspaceId: "ws_1",
  channel: "feishu",
  chatId: "oc_dev",
  threadId: "omt_1",
};

const fullCapabilities: ChannelCapabilities = {
  groupAllMessages: true,
  threads: true,
  reactions: true,
  interactiveCards: true,
  streamingCard: true,
};

const sampleL1Action: ProposedAction = {
  type: "reply_in_thread",
  level: "L1",
  target: "omt_1",
  deliveryStyle: "streaming_card",
  content: "请先检查 Redis 内存上限和近期大 key 变更。",
  itemRef: null,
};

describe("PolicyGate", () => {
  it("enforces dry_run, off, quiet hours, and action allowlist deterministically", async () => {
    const clock = new VirtualClock(Date.UTC(2026, 10, 30, 14, 0, 0));
    const store = new SqliteEventStore({ dbPath: ":memory:", clock });
    const gate = new PolicyGate({ outboxStore: store, clock });

    try {
      const cfg = PolicyConfigSchema.parse({
        defaults: {
          mode: "dry_run",
          quietHours: { timezone: "UTC", startHour: 22, endHour: 8 },
          allowedActionTypes: ["reply_in_thread"],
        },
        chats: {
          oc_dev: { enabled: true },
        },
      });
      const dryPolicy = resolveEffectiveChatPolicy(cfg, "oc_dev");

      const vDry = await gate.evaluate({
        scope,
        policy: dryPolicy,
        capabilities: fullCapabilities,
        action: sampleL1Action,
        triggeredByImmediate: false,
      });
      expect(vDry.outcome).toBe("dry_run");
      expect(vDry.matchedRule).toBe("dry_run_mode");

      // Disallowed action type (e.g. prompt injection trying to trigger send_dm).
      const vDisallowed = await gate.evaluate({
        scope,
        policy: { ...dryPolicy, mode: "live" },
        capabilities: fullCapabilities,
        action: { ...sampleL1Action, type: "send_dm", level: "L2" },
        triggeredByImmediate: false,
      });
      expect(vDisallowed.outcome).toBe("reject");
      expect(vDisallowed.matchedRule).toBe("action_allowlist");

      // Quiet hours blocks proactive, allows explicit @-mention.
      clock.setMs(Date.UTC(2026, 10, 30, 23, 0, 0));
      const vQuiet = await gate.evaluate({
        scope,
        policy: { ...dryPolicy, mode: "live" },
        capabilities: fullCapabilities,
        action: sampleL1Action,
        triggeredByImmediate: false,
      });
      expect(vQuiet.outcome).toBe("reject");
      expect(vQuiet.matchedRule).toBe("quiet_hours");

      const vSummon = await gate.evaluate({
        scope,
        policy: { ...dryPolicy, mode: "live" },
        capabilities: fullCapabilities,
        action: sampleL1Action,
        triggeredByImmediate: true,
      });
      expect(vSummon.outcome).toBe("allow");
    } finally {
      store.close();
    }
  });

  it("enforces thread cooldown, daily proactive cap, token budget, and duplicate suppression", async () => {
    const startMs = Date.UTC(2026, 10, 30, 10, 0, 0);
    const clock = new VirtualClock(startMs);
    const store = new SqliteEventStore({ dbPath: ":memory:", clock });
    const gate = new PolicyGate({ outboxStore: store, clock });

    const policy = resolveEffectiveChatPolicy(
      PolicyConfigSchema.parse({
        defaults: {
          mode: "live",
          rateLimits: {
            threadCooldownMs: 60_000,
            maxProactivePerChatPerDay: 2,
            dailyTokenBudget: 1_000,
          },
          allowedActionTypes: ["reply_in_thread", "propose_meeting"],
        },
        chats: { oc_dev: { enabled: true } },
      }),
      "oc_dev",
    );

    try {
      // Seed 1 sent message in thread at t=0.
      await store.createAction({
        actionId: "act_1",
        idempotencyKey: "act_1",
        scope,
        actionType: "reply_in_thread",
        level: "L1",
        deliveryStyle: "short_reply",
        target: "omt_1",
        content: sampleL1Action.content,
        proactive: true,
        status: "sent",
        createdAtMs: startMs,
        updatedAtMs: startMs,
        sentAtMs: startMs,
      });

      // Within 60s cooldown -> rejected.
      clock.setMs(startMs + 30_000);
      const vCooldown = await gate.evaluate({
        scope,
        policy,
        capabilities: fullCapabilities,
        action: { ...sampleL1Action, content: "完全不同的新提示" },
        triggeredByImmediate: false,
      });
      expect(vCooldown.outcome).toBe("reject");
      expect(vCooldown.matchedRule).toBe("thread_cooldown");

      // After cooldown, identical/near-duplicate text -> rejected for proactive actions...
      clock.setMs(startMs + 120_000);
      const vDup = await gate.evaluate({
        scope,
        policy,
        capabilities: fullCapabilities,
        action: {
          ...sampleL1Action,
          content: "请先检查 Redis 内存上限和近期大 key 变更！",
        },
        triggeredByImmediate: false,
      });
      expect(vDup.outcome).toBe("reject");
      expect(vDup.matchedRule).toBe("duplicate_suppression");

      // ...but explicit @-mention / DM re-asking the same question must NOT be suppressed.
      const vSummonDup = await gate.evaluate({
        scope,
        policy,
        capabilities: fullCapabilities,
        action: {
          ...sampleL1Action,
          content: "请先检查 Redis 内存上限和近期大 key 变更！",
        },
        triggeredByImmediate: true,
      });
      expect(vSummonDup.outcome).toBe("allow");

      // Token budget exhausted -> rejected for proactive actions.
      await store.recordTokenUsage({
        scope,
        model: "gpt-4o",
        inputTokens: 800,
        outputTokens: 300,
        recordedAtMs: startMs + 120_000,
      });
      const vBudget = await gate.evaluate({
        scope,
        policy,
        capabilities: fullCapabilities,
        action: { ...sampleL1Action, content: "全新排查步骤：检查慢查询" },
        triggeredByImmediate: false,
      });
      expect(vBudget.outcome).toBe("reject");
      expect(vBudget.matchedRule).toBe("daily_token_budget");

      // L2 action requires confirmation unless explicitly allowlisted.
      const vL2 = await gate.evaluate({
        scope,
        policy,
        capabilities: fullCapabilities,
        action: {
          type: "propose_meeting",
          level: "L2",
          target: "oc_dev",
          deliveryStyle: "card",
          content: "建议今天 15:00 拉 30 分钟故障复盘会",
          itemRef: null,
        },
        triggeredByImmediate: true,
      });
      expect(vL2.outcome).toBe("require_confirmation");
      expect(vL2.matchedRule).toBe("l2_confirmation_required");

      // Capability downgrade: streaming_card -> short_reply when channel lacks cards.
      const vDowngrade = await gate.evaluate({
        scope,
        policy,
        capabilities: {
          ...fullCapabilities,
          streamingCard: false,
          interactiveCards: false,
        },
        action: { ...sampleL1Action, content: "另一个不同回答" },
        triggeredByImmediate: true,
      });
      expect(vDowngrade.outcome).toBe("allow");
      expect(vDowngrade.effectiveDeliveryStyle).toBe("short_reply");
    } finally {
      store.close();
    }
  });

  it("computes bigram similarity across CJK and Latin text", () => {
    expect(computeTextSimilarity("已经修复了", "已经修复了！")).toBe(1);
    expect(computeTextSimilarity("检查 Redis", "今天吃什么")).toBeLessThan(0.2);
  });
});
