import {
  VirtualClock,
  ZiluPipeline,
  type ChannelCapabilities,
  type DecisionTraceRecord,
  type ModelClient,
  type PipelineEvaluationTrace,
  type PolicyConfig,
  type UnifiedEvent,
} from "../core/index.js";
import { SqliteEventStore } from "../support/storage/index.js";
import {
  evaluateReplayAgainstLabels,
  type ReplayEvaluationMetrics,
  type ReplayLabel,
} from "./evaluator.js";
import {
  SandboxChannelAdapter,
  type SandboxReaction,
  type SandboxSentMessage,
} from "./sandbox-channel.js";

export interface ReplayRunInput {
  readonly events: readonly UnifiedEvent[];
  readonly policy: PolicyConfig;
  readonly policySha256?: string;
  readonly modelClient: ModelClient;
  readonly capabilities?: Partial<ChannelCapabilities>;
  readonly labels?: readonly ReplayLabel[];
  /** Extra virtual time advanced after the final event to drain pending debounced evaluations. */
  readonly drainMs?: number;
}

export interface ReplayRunResult {
  readonly traces: readonly PipelineEvaluationTrace[];
  readonly persistedTraces: readonly DecisionTraceRecord[];
  readonly sentMessages: readonly SandboxSentMessage[];
  readonly reactions: readonly SandboxReaction[];
  readonly metrics?: ReplayEvaluationMetrics;
}

/**
 * Runs a deterministic single-step replay over historical events using a VirtualClock,
 * isolated in-memory SQLite store, and SandboxChannelAdapter.
 *
 * Note (architecture §7): Offline replay evaluates single-step P0 decisions only;
 * multi-step P1/P2 follow-up loops require live or interactive simulation due to counterfactual branching.
 */
export async function runHistoricalReplay(
  input: ReplayRunInput,
): Promise<ReplayRunResult> {
  const sortedEvents = [...input.events].sort(
    (a, b) =>
      a.occurredAtMs - b.occurredAtMs || a.eventId.localeCompare(b.eventId),
  );

  const initialMs = sortedEvents[0]?.occurredAtMs ?? 0;
  const clock = new VirtualClock(initialMs);
  const store = new SqliteEventStore({ dbPath: ":memory:", clock });
  const channel = new SandboxChannelAdapter(input.capabilities);

  let traceCounter = 0;
  let actionCounter = 0;
  const allTraces: PipelineEvaluationTrace[] = [];

  const pipeline = new ZiluPipeline({
    channel,
    eventStore: store,
    windowStore: store,
    outboxStore: store,
    traceStore: store,
    modelClient: input.modelClient,
    getPolicy: () => input.policy,
    ...(input.policySha256 !== undefined
      ? { getPolicySha256: () => input.policySha256 }
      : {}),
    clock,
    traceIdFactory: () => {
      traceCounter += 1;
      return `replay_trace_${String(traceCounter).padStart(4, "0")}`;
    },
    actionIdFactory: () => {
      actionCounter += 1;
      return `replay_action_${String(actionCounter).padStart(4, "0")}`;
    },
  });

  try {
    for (const evt of sortedEvents) {
      if (evt.occurredAtMs > clock.nowMs()) {
        // Advance clock to fire any due windows prior to this event.
        clock.setMs(evt.occurredAtMs);
        const priorTraces = await pipeline.processDueTasks();
        allTraces.push(...priorTraces);
      }

      await pipeline.handleEvent(evt);
      await pipeline.ingestor.flushPending();

      // Immediate triggers (e.g. @-mention / DM / high-priority keyword) fire at current time.
      const immediateTraces = await pipeline.processDueTasks();
      allTraces.push(...immediateTraces);
    }

    // Drain any remaining debounced windows after the final event.
    const drainMs =
      input.drainMs ??
      input.policy.defaults.debounce.maxWaitMs +
        input.policy.defaults.debounce.silenceWindowMs +
        1_000;
    clock.advanceByMs(drainMs);
    const tailTraces = await pipeline.processDueTasks();
    allTraces.push(...tailTraces);

    const persistedTraces = await store.listTraces({ limit: 10_000 });
    const metrics = input.labels
      ? evaluateReplayAgainstLabels(allTraces, input.labels)
      : undefined;

    return {
      traces: allTraces,
      persistedTraces,
      sentMessages: channel.sentMessages,
      reactions: channel.reactions,
      ...(metrics !== undefined ? { metrics } : {}),
    };
  } finally {
    store.close();
  }
}
