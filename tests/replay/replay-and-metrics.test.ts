import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  PolicyConfigSchema,
  type PipelineEvaluationTrace,
} from "../../src/core/index.js";
import {
  compareReplayReports,
  evaluateReplayAgainstLabels,
  parseEventsFromJsonl,
  parseLabelsFromJsonl,
  RecordedModelClient,
  runHistoricalReplay,
  type RecordedResponseEntry,
} from "../../src/replay/index.js";
import { loadPolicyFromFile } from "../../src/support/config/index.js";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);

describe("Historical Replay, Persistence, and Metrics", () => {
  const eventsPath = path.join(repoRoot, "examples", "replay", "events.jsonl");
  const labelsPath = path.join(repoRoot, "examples", "replay", "labels.jsonl");
  const recordedPath = path.join(
    repoRoot,
    "examples",
    "replay",
    "recorded-responses.json",
  );
  const policyPath = path.join(repoRoot, "config", "policy.example.json");

  const sampleEvents = parseEventsFromJsonl(fs.readFileSync(eventsPath, "utf8"));
  const sampleLabels = parseLabelsFromJsonl(fs.readFileSync(labelsPath, "utf8"));
  const sampleResponses = JSON.parse(
    fs.readFileSync(recordedPath, "utf8"),
  ) as RecordedResponseEntry[];
  const samplePolicy = loadPolicyFromFile(policyPath);

  it("replays synthetic benchmark deterministically, persists all traces (including ignore), and computes exact metrics", async () => {
    const run1 = await runHistoricalReplay({
      events: sampleEvents,
      policy: samplePolicy.config,
      policySha256: samplePolicy.sha256,
      modelClient: new RecordedModelClient(sampleResponses),
      labels: sampleLabels,
    });

    const run2 = await runHistoricalReplay({
      events: sampleEvents,
      policy: samplePolicy.config,
      policySha256: samplePolicy.sha256,
      modelClient: new RecordedModelClient(sampleResponses),
      labels: sampleLabels,
    });

    // Recorded replay must be 100% reproducible.
    expect(run1.traces).toEqual(run2.traces);
    expect(run1.sentMessages).toEqual(run2.sentMessages);
    expect(run1.metrics).toEqual(run2.metrics);

    // Verify all 3 evaluation windows (ignore + 2 acts) were persisted to decision_traces.
    expect(run1.traces).toHaveLength(3);
    expect(run1.persistedTraces).toHaveLength(3);
    expect(run1.persistedTraces.map((t) => t.decisionOutcome)).toEqual([
      "ignore",
      "act",
      "act",
    ]);
    expect(run1.persistedTraces[0]?.policySha256).toBe(samplePolicy.sha256);

    // Explicit @-mention (msg_004) gets instant OnIt reaction; proactive threads do not.
    expect(run1.reactions).toEqual([{ messageId: "msg_004", emojiType: "OnIt" }]);
    expect(run1.sentMessages).toHaveLength(2);
    expect(run1.sentMessages[0]?.deliveryStyle).toBe("short_reply");
    expect(run1.sentMessages[1]?.deliveryStyle).toBe("streaming_card");

    expect(run1.metrics?.matchedCount).toBe(3);
    expect(run1.metrics?.proactiveInterventionAccuracy).toBe(1);
    expect(run1.metrics?.falseInterruptRate).toBe(0);
    expect(run1.metrics?.missedInterventionRate).toBe(0);
  });

  it("reflects policy changes cleanly when comparing dry_run vs live on identical history", async () => {
    const dryRunPolicy = PolicyConfigSchema.parse({
      ...samplePolicy.config,
      chats: {
        oc_example_project_group: {
          ...samplePolicy.config.chats["oc_example_project_group"],
          mode: "dry_run",
        },
      },
    });

    const dryRes = await runHistoricalReplay({
      events: sampleEvents,
      policy: dryRunPolicy,
      modelClient: new RecordedModelClient(sampleResponses),
      labels: sampleLabels,
    });

    // Decisions are still evaluated and traced, but 0 messages are emitted in dry_run.
    expect(dryRes.traces).toHaveLength(3);
    expect(dryRes.sentMessages).toEqual([]);
    expect(
      dryRes.traces
        .filter((t) => t.effectiveDecision === "act")
        .every((t) => t.actionResults[0]?.verdict.outcome === "dry_run"),
    ).toBe(true);
  });

  it("computes accuracy, false-interrupt, missed-intervention, and null-safe denominators accurately", () => {
    const mockTraces: PipelineEvaluationTrace[] = [
      {
        traceId: "t1",
        windowKey: "w1",
        scope: { workspaceId: "ws", channel: "feishu", chatId: "c1", threadId: "th1" },
        snapshotAtMs: 1,
        eventIds: ["e1"],
        messageIds: ["m1"],
        effectiveDecision: "act", // True positive
        triage: { outcome: "escalate", stage: "triage_model", reason: "q", detectedSignals: [] },
        actionResults: [],
      },
      {
        traceId: "t2",
        windowKey: "w2",
        scope: { workspaceId: "ws", channel: "feishu", chatId: "c1", threadId: "th2" },
        snapshotAtMs: 2,
        eventIds: ["e2"],
        messageIds: ["m2"],
        effectiveDecision: "act", // False interrupt (label expected ignore)
        triage: { outcome: "escalate", stage: "triage_model", reason: "q", detectedSignals: [] },
        actionResults: [],
      },
      {
        traceId: "t3",
        windowKey: "w3",
        scope: { workspaceId: "ws", channel: "feishu", chatId: "c1", threadId: "th3" },
        snapshotAtMs: 3,
        eventIds: ["e3"],
        messageIds: ["m3"],
        effectiveDecision: "observe", // Missed intervention (label expected act)
        triage: { outcome: "observe", stage: "triage_model", reason: "wait", detectedSignals: [] },
        actionResults: [],
      },
    ];

    const labels = [
      { chatId: "c1", messageId: "m1", expectedDecision: "act" as const },
      { chatId: "c1", messageId: "m2", expectedDecision: "ignore" as const },
      { chatId: "c1", messageId: "m3", expectedDecision: "act" as const },
    ];

    const report = evaluateReplayAgainstLabels(mockTraces, labels);
    expect(report.proactiveInterventionAccuracy).toBe(0.5); // 1 / 2
    expect(report.falseInterruptRate).toBe(0.5); // 1 / 2
    expect(report.missedInterventionRate).toBe(0.5); // 1 / 2

    // Null denominator safety when no acts are predicted or expected.
    const emptyReport = evaluateReplayAgainstLabels([], [
      { chatId: "c1", messageId: "m9", expectedDecision: "ignore" },
    ]);
    expect(emptyReport.proactiveInterventionAccuracy).toBeNull();
    expect(emptyReport.falseInterruptRate).toBeNull();
    expect(emptyReport.missedInterventionRate).toBeNull();

    const diff = compareReplayReports(report, {
      ...report,
      actCount: 1,
      matchedCount: 2,
      proactiveInterventionAccuracy: 1,
      falseInterruptRate: 0,
      missedInterventionRate: 0.5,
    });
    expect(diff.accuracyDelta).toBe(0.5);
    expect(diff.falseInterruptDelta).toBe(-0.5);
  });
});
