import { describe, expect, it } from "vitest";
import { parseDecisionOutput, VirtualClock } from "../../src/core/index.js";

const baseAssessment = {
  value: "Clear incremental help",
  responsibility: "Within configured group profile",
  contextSufficiency: "Sufficient from thread context",
  timing: "Discussion paused",
  risk: "Low",
};

describe("DecisionOutput contract", () => {
  it("rejects an act decision with no proposed actions", () => {
    expect(() =>
      parseDecisionOutput({
        decision: "act",
        summary: "Question unanswered for 20m",
        assessment: baseAssessment,
        evidence: ["om_123"],
        actions: [],
      }),
    ).toThrow(/at least one proposed action/i);
  });

  it("rejects observe and ignore decisions that attach actions", () => {
    for (const decision of ["observe", "ignore"] as const) {
      expect(() =>
        parseDecisionOutput({
          decision,
          summary: "Casual chat",
          assessment: baseAssessment,
          evidence: ["om_123"],
          actions: [
            {
              type: "reply_in_thread",
              level: "L1",
              target: "omt_1",
              content: "Hello",
            },
          ],
        }),
      ).toThrow(/must not include actions/i);
    }
  });

  it("accepts valid act, observe, and ignore decisions", () => {
    const act = parseDecisionOutput({
      decision: "act",
      summary: "Share troubleshooting checklist",
      assessment: baseAssessment,
      evidence: ["om_123"],
      actions: [
        {
          type: "reply_in_thread",
          level: "L1",
          target: "omt_1",
          deliveryStyle: "streaming_card",
          content: "Check the webhook timeout first.",
        },
      ],
    });
    expect(act.decision).toBe("act");
    expect(act.actions[0]?.deliveryStyle).toBe("streaming_card");

    const silence = parseDecisionOutput({
      decision: "ignore",
      summary: "Small talk",
      assessment: baseAssessment,
      evidence: ["om_124"],
      actions: [],
    });
    expect(silence.decision).toBe("ignore");
    expect(silence.actions).toEqual([]);
  });
});

describe("VirtualClock", () => {
  it("advances monotonically and rejects moving backwards", () => {
    const clock = new VirtualClock(1_700_000_000_000);
    clock.advanceByMs(5_000);
    expect(clock.nowMs()).toBe(1_700_000_005_000);
    expect(() => clock.advanceByMs(-1)).toThrow(RangeError);
    expect(() => clock.setMs(1_700_000_000_000)).toThrow(RangeError);
  });
});
