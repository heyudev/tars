import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildWindowKey,
  PolicyConfigSchema,
  resolveEffectiveChatPolicy,
  VirtualClock,
  WindowAggregator,
  type UnifiedEvent,
} from "../../src/core/index.js";
import { SqliteEventStore } from "../../src/support/storage/index.js";

const testPolicy = PolicyConfigSchema.parse({
  defaults: {
    mode: "live",
    debounce: { silenceWindowMs: 15_000, maxWaitMs: 60_000 },
    highPriorityKeywords: ["SEV1", "线上故障"],
  },
  chats: {
    oc_dev: { enabled: true, profiles: ["tech_support", "project_followup"] },
  },
});

const devChatPolicy = resolveEffectiveChatPolicy(testPolicy, "oc_dev");

function makeMsg(
  id: string,
  occurredAtMs: number,
  overrides: Partial<UnifiedEvent> = {},
): UnifiedEvent {
  return {
    eventId: `evt_${id}`,
    kind: "message.received",
    occurredAtMs,
    scope: {
      workspaceId: "ws_1",
      channel: "feishu",
      chatId: "oc_dev",
      threadId: "omt_1",
    },
    actor: { id: "ou_alice", kind: "user" },
    messageId: `om_${id}`,
    text: `message ${id}`,
    ...overrides,
  };
}

describe("WindowAggregator & Persistent Debounce Scheduler", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("coalesces rapid burst messages into a single evaluation after silenceWindowMs", async () => {
    const clock = new VirtualClock(1_000_000);
    const store = new SqliteEventStore({ dbPath: ":memory:", clock });
    const aggregator = new WindowAggregator({
      eventStore: store,
      windowStore: store,
      clock,
    });

    try {
      // 5 messages sent 2 seconds apart (total 8s span).
      for (let i = 0; i < 5; i++) {
        const ts = 1_000_000 + i * 2_000;
        clock.setMs(ts);
        const evt = makeMsg(`burst_${i}`, ts);
        await store.recordEventIfNew(evt);
        await aggregator.onMessageEvent(evt, devChatPolicy);
      }

      // 14s after last message (1_008_000 + 14_000 = 1_022_000): not due yet.
      expect(await store.claimDueTasks(1_022_000)).toEqual([]);

      // 15s after last message (1_023_000): exactly 1 evaluation task claimed.
      const due = await store.claimDueTasks(1_023_000);
      expect(due).toHaveLength(1);
      expect(due[0]?.kind).toBe("evaluate_window");
      expect(due[0]?.runAtMs).toBe(1_023_000);

      const snapshot = await aggregator.prepareEvaluationSnapshot(
        buildWindowKey(due[0]!.scope),
        devChatPolicy,
      );
      expect(snapshot?.newEvents).toHaveLength(5);
    } finally {
      store.close();
    }
  });

  it("forces evaluation at maxWaitMs during continuous heated discussion", async () => {
    const clock = new VirtualClock(2_000_000);
    const store = new SqliteEventStore({ dbPath: ":memory:", clock });
    const aggregator = new WindowAggregator({
      eventStore: store,
      windowStore: store,
      clock,
    });

    try {
      // Messages arrive every 10s (< silenceWindowMs 15s) for 70s.
      for (let i = 0; i <= 7; i++) {
        const ts = 2_000_000 + i * 10_000;
        clock.setMs(ts);
        const evt = makeMsg(`heated_${i}`, ts);
        await store.recordEventIfNew(evt);
        const res = await aggregator.onMessageEvent(evt, devChatPolicy);
        // Must never push past firstEventAtMs + maxWaitMs (2_060_000).
        expect(res.task.runAtMs).toBeLessThanOrEqual(2_060_000);
      }

      const due = await store.claimDueTasks(2_060_000);
      expect(due).toHaveLength(1);
      expect(due[0]?.runAtMs).toBe(2_060_000);
    } finally {
      store.close();
    }
  });

  it("triggers immediate evaluation for @-mentions, DMs, and high-priority keywords", async () => {
    const clock = new VirtualClock(3_000_000);
    const store = new SqliteEventStore({ dbPath: ":memory:", clock });
    const aggregator = new WindowAggregator({
      eventStore: store,
      windowStore: store,
      clock,
    });

    try {
      const mentionEvt = makeMsg("at_bot", 3_000_000, {
        mentionsBot: true,
        scope: { workspaceId: "ws_1", channel: "feishu", chatId: "oc_dev", threadId: "t_mention" },
      });
      await store.recordEventIfNew(mentionEvt);
      const r1 = await aggregator.onMessageEvent(mentionEvt, devChatPolicy);
      expect(r1.immediate).toBe(true);
      expect(r1.task.runAtMs).toBe(3_000_000);

      const kwEvt = makeMsg("sev1", 3_000_000, {
        text: "触发 SEV1 告警，支付接口超时",
        scope: { workspaceId: "ws_1", channel: "feishu", chatId: "oc_dev", threadId: "t_sev1" },
      });
      await store.recordEventIfNew(kwEvt);
      const r2 = await aggregator.onMessageEvent(kwEvt, devChatPolicy);
      expect(r2.immediate).toBe(true);
      expect(r2.task.runAtMs).toBe(3_000_000);

      const due = await store.claimDueTasks(3_000_000);
      expect(due).toHaveLength(2);
    } finally {
      store.close();
    }
  });

  it("isolates threads and preserves pending scheduled tasks across SQLite restarts", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zilu-sched-"));
    tempDirs.push(dir);
    const dbPath = path.join(dir, "zilu.db");
    const clock = new VirtualClock(4_000_000);

    const store1 = new SqliteEventStore({ dbPath, clock });
    const agg1 = new WindowAggregator({
      eventStore: store1,
      windowStore: store1,
      clock,
    });

    const t1Evt = makeMsg("t1", 4_000_000, {
      scope: { workspaceId: "ws_1", channel: "feishu", chatId: "oc_dev", threadId: "omt_A" },
    });
    const t2Evt = makeMsg("t2", 4_005_000, {
      scope: { workspaceId: "ws_1", channel: "feishu", chatId: "oc_dev", threadId: "omt_B" },
    });
    await store1.recordEventIfNew(t1Evt);
    await agg1.onMessageEvent(t1Evt, devChatPolicy);
    clock.setMs(4_005_000);
    await store1.recordEventIfNew(t2Evt);
    await agg1.onMessageEvent(t2Evt, devChatPolicy);
    store1.close();

    // Simulate process restart against same SQLite DB.
    const store2 = new SqliteEventStore({ dbPath, clock });
    try {
      const dueAt15s = await store2.claimDueTasks(4_015_000);
      expect(dueAt15s).toHaveLength(1);
      expect(dueAt15s[0]?.scope.threadId).toBe("omt_A");

      const dueAt20s = await store2.claimDueTasks(4_020_000);
      expect(dueAt20s).toHaveLength(1);
      expect(dueAt20s[0]?.scope.threadId).toBe("omt_B");
    } finally {
      store2.close();
    }
  });
});
