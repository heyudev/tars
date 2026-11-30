import { describe, expect, it, vi } from "vitest";
import {
  PolicyConfigSchema,
  resolveEffectiveChatPolicy,
  TriageEngine,
  VirtualClock,
  type EvaluationSnapshot,
  type ModelClient,
  type UnifiedEvent,
} from "../../src/core/index.js";

function makeSnapshot(
  overrides: Partial<EvaluationSnapshot> = {},
): EvaluationSnapshot {
  const policy = resolveEffectiveChatPolicy(
    PolicyConfigSchema.parse({
      defaults: {
        mode: "live",
        quietHours: { timezone: "UTC", startHour: 22, endHour: 8 },
      },
      chats: {
        oc_dev: {
          enabled: true,
          profiles: ["tech_support", "project_followup"],
          staticContext: { summary: "Backend engineering group" },
        },
      },
    }),
    "oc_dev",
  );

  const defaultEvent: UnifiedEvent = {
    eventId: "evt_1",
    kind: "message.received",
    occurredAtMs: Date.UTC(2026, 10, 30, 10, 0, 0),
    scope: { workspaceId: "ws_1", channel: "feishu", chatId: "oc_dev" },
    actor: { id: "ou_alice", kind: "user" },
    messageId: "om_1",
    text: "Does anyone know why staging Redis is throwing OOM?",
  };

  return {
    windowKey: "ws_1:feishu:oc_dev:__main__",
    scope: defaultEvent.scope,
    snapshotAtMs: Date.UTC(2026, 10, 30, 10, 1, 0),
    newEvents: [defaultEvent],
    recentContextEvents: [],
    triggeredByImmediate: false,
    policy,
    ...overrides,
  };
}

function createMockModelClient(
  decideFn: ModelClient["decideStructured"],
): ModelClient {
  return {
    decideStructured: decideFn,
    generateStream: async function* () {
      yield "";
    },
  };
}

describe("TriageEngine", () => {
  it("filters disabled chats, quiet hours, and noise-only messages with zero LLM calls", async () => {
    const decideSpy = vi.fn();
    const modelClient = createMockModelClient(decideSpy);
    // 23:00 UTC -> inside quiet hours (22..8 UTC).
    const nightClock = new VirtualClock(Date.UTC(2026, 10, 30, 23, 0, 0));
    const engine = new TriageEngine({ modelClient, clock: nightClock });

    // 1) Unlisted/disabled chat
    const disabledPolicy = resolveEffectiveChatPolicy(
      PolicyConfigSchema.parse({}),
      "oc_unlisted",
    );
    const rDisabled = await engine.evaluate(
      makeSnapshot({ policy: disabledPolicy }),
    );
    expect(rDisabled.outcome).toBe("ignore");
    expect(rDisabled.stage).toBe("rule_filter");

    // 2) Quiet hours
    const rQuiet = await engine.evaluate(makeSnapshot());
    expect(rQuiet.outcome).toBe("ignore");
    expect(rQuiet.reason).toBe("quiet_hours");

    // 3) Sticker/emoji-only noise during daytime
    const dayClock = new VirtualClock(Date.UTC(2026, 10, 30, 12, 0, 0));
    const dayEngine = new TriageEngine({ modelClient, clock: dayClock });
    const rNoise = await dayEngine.evaluate(
      makeSnapshot({
        newEvents: [
          {
            eventId: "evt_noise",
            kind: "message.received",
            occurredAtMs: Date.UTC(2026, 10, 30, 12, 0, 0),
            scope: { workspaceId: "ws_1", channel: "feishu", chatId: "oc_dev" },
            actor: { id: "ou_bob", kind: "user" },
            text: "[sticker]",
          },
        ],
      }),
    );
    expect(rNoise.outcome).toBe("ignore");
    expect(rNoise.reason).toBe("no_substantive_content");

    expect(decideSpy).not.toHaveBeenCalled();
  });

  it("escalates explicit @-mentions directly via fast path even during quiet hours", async () => {
    const decideSpy = vi.fn();
    const nightClock = new VirtualClock(Date.UTC(2026, 10, 30, 23, 30, 0));
    const engine = new TriageEngine({
      modelClient: createMockModelClient(decideSpy),
      clock: nightClock,
    });

    const res = await engine.evaluate(
      makeSnapshot({ triggeredByImmediate: true }),
    );
    expect(res.outcome).toBe("escalate");
    expect(res.stage).toBe("fast_path");
    expect(decideSpy).not.toHaveBeenCalled();
  });

  it("uses lightweight triage model to filter small talk and escalate real work signals", async () => {
    const dayClock = new VirtualClock(Date.UTC(2026, 10, 30, 14, 0, 0));
    const modelClient = createMockModelClient(async ({ schema }) => ({
      value: schema.parse({
        outcome: "ignore",
        reason: "Lunch chat",
        detectedSignals: [],
        confidence: 0.95,
      }),
      model: "gpt-4o-mini",
      usage: { inputTokens: 120, outputTokens: 25 },
    }));

    const engine = new TriageEngine({ modelClient, clock: dayClock });
    const res = await engine.evaluate(makeSnapshot());
    expect(res.outcome).toBe("ignore");
    expect(res.stage).toBe("triage_model");
    expect(res.usage?.inputTokens).toBe(120);
  });

  it("degrades safely to observe when triage model times out or fails", async () => {
    const dayClock = new VirtualClock(Date.UTC(2026, 10, 30, 14, 0, 0));
    const failingClient = createMockModelClient(async () => {
      throw new Error("upstream 504 timeout");
    });

    const engine = new TriageEngine({
      modelClient: failingClient,
      clock: dayClock,
    });
    const res = await engine.evaluate(makeSnapshot());
    expect(res.outcome).toBe("observe");
    expect(res.stage).toBe("fallback");
    expect(res.reason).toContain("504 timeout");
  });
});
