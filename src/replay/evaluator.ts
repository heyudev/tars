import { z } from "zod";
import {
  ActionTypeSchema,
  type PipelineEvaluationTrace,
} from "../core/index.js";

export const ReplayLabelSchema = z.object({
  eventId: z.string().min(1).optional(),
  messageId: z.string().min(1).optional(),
  chatId: z.string().min(1),
  threadId: z.string().min(1).optional(),
  expectedDecision: z.enum(["act", "observe", "ignore"]),
  expectedActionType: ActionTypeSchema.optional(),
  note: z.string().optional(),
});
export type ReplayLabel = z.infer<typeof ReplayLabelSchema>;

export interface LabelComparisonItem {
  readonly label: ReplayLabel;
  readonly actualDecision: "act" | "observe" | "ignore" | "not_evaluated";
  readonly matched: boolean;
  readonly traceId?: string;
}

export interface ReplayEvaluationMetrics {
  readonly totalEvaluations: number;
  readonly actCount: number;
  readonly observeCount: number;
  readonly ignoreCount: number;
  readonly labeledCount: number;
  readonly matchedCount: number;
  /** True-positive act / all labeled act predictions (null if 0 labeled acts). */
  readonly proactiveInterventionAccuracy: number | null;
  /** False-positive act / all labeled act predictions (null if 0 labeled acts). */
  readonly falseInterruptRate: number | null;
  /** Missed act (predicted observe/ignore/none when label=act) / total expected acts (null if 0 expected acts). */
  readonly missedInterventionRate: number | null;
  readonly details: readonly LabelComparisonItem[];
}

export interface ReplayComparisonDiff {
  readonly deltaActCount: number;
  readonly deltaMatchedCount: number;
  readonly accuracyDelta: number | null;
  readonly falseInterruptDelta: number | null;
  readonly missedInterventionDelta: number | null;
}

export function parseLabelsFromJsonl(jsonl: string): ReplayLabel[] {
  return jsonl
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => ReplayLabelSchema.parse(JSON.parse(line) as unknown));
}

function findMatchingTrace(
  traces: readonly PipelineEvaluationTrace[],
  label: ReplayLabel,
): PipelineEvaluationTrace | undefined {
  if (label.eventId) {
    const byEvent = traces.find((t) => t.eventIds.includes(label.eventId!));
    if (byEvent) return byEvent;
  }
  if (label.messageId) {
    const byMsg = traces.find((t) => t.messageIds.includes(label.messageId!));
    if (byMsg) return byMsg;
  }
  return traces.find(
    (t) =>
      t.scope.chatId === label.chatId &&
      (label.threadId === undefined || t.scope.threadId === label.threadId),
  );
}

/**
 * Evaluates single-step P0 replay decisions against human annotations.
 * Produces null (never fabricated numbers) when a metric's denominator is 0.
 */
export function evaluateReplayAgainstLabels(
  traces: readonly PipelineEvaluationTrace[],
  labels: readonly ReplayLabel[],
): ReplayEvaluationMetrics {
  let actCount = 0;
  let observeCount = 0;
  let ignoreCount = 0;

  for (const t of traces) {
    if (t.effectiveDecision === "act") actCount += 1;
    else if (t.effectiveDecision === "observe") observeCount += 1;
    else ignoreCount += 1;
  }

  const details: LabelComparisonItem[] = [];
  let matchedCount = 0;
  let predictedActOnLabeled = 0;
  let truePositiveAct = 0;
  let falsePositiveAct = 0;
  let expectedActTotal = 0;
  let missedAct = 0;

  for (const label of labels) {
    const trace = findMatchingTrace(traces, label);
    const actualDecision = trace ? trace.effectiveDecision : "not_evaluated";
    const matched = actualDecision === label.expectedDecision;
    if (matched) matchedCount += 1;

    if (actualDecision === "act") {
      predictedActOnLabeled += 1;
      if (label.expectedDecision === "act") truePositiveAct += 1;
      else falsePositiveAct += 1;
    }

    if (label.expectedDecision === "act") {
      expectedActTotal += 1;
      if (actualDecision !== "act") missedAct += 1;
    }

    details.push({
      label,
      actualDecision,
      matched,
      ...(trace ? { traceId: trace.traceId } : {}),
    });
  }

  return {
    totalEvaluations: traces.length,
    actCount,
    observeCount,
    ignoreCount,
    labeledCount: labels.length,
    matchedCount,
    proactiveInterventionAccuracy:
      predictedActOnLabeled > 0 ? truePositiveAct / predictedActOnLabeled : null,
    falseInterruptRate:
      predictedActOnLabeled > 0 ? falsePositiveAct / predictedActOnLabeled : null,
    missedInterventionRate:
      expectedActTotal > 0 ? missedAct / expectedActTotal : null,
    details,
  };
}

export function compareReplayReports(
  baseline: ReplayEvaluationMetrics,
  candidate: ReplayEvaluationMetrics,
): ReplayComparisonDiff {
  const diffNullable = (a: number | null, b: number | null): number | null =>
    a !== null && b !== null ? b - a : null;

  return {
    deltaActCount: candidate.actCount - baseline.actCount,
    deltaMatchedCount: candidate.matchedCount - baseline.matchedCount,
    accuracyDelta: diffNullable(
      baseline.proactiveInterventionAccuracy,
      candidate.proactiveInterventionAccuracy,
    ),
    falseInterruptDelta: diffNullable(
      baseline.falseInterruptRate,
      candidate.falseInterruptRate,
    ),
    missedInterventionDelta: diffNullable(
      baseline.missedInterventionRate,
      candidate.missedInterventionRate,
    ),
  };
}
