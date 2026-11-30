import crypto from "node:crypto";
import {
  ActionExecutor,
  type ExecuteActionResult,
} from "../actions/action-executor.js";
import {
  DeliberationEngine,
  buildStreamingReplyMessages,
  type DeliberationResult,
} from "../decision/deliberation-engine.js";
import { EventIngestor, type IngestResult } from "../ingest/event-ingestor.js";
import { PolicyGate, type GateVerdict } from "../policy/policy-gate.js";
import type { ChannelAdapter } from "../ports/channel.js";
import type { Clock } from "../ports/clock.js";
import { SystemClock } from "../ports/clock.js";
import type { ModelClient } from "../ports/llm.js";
import type {
  ActionOutboxStore,
  DecisionTraceRecord,
  DecisionTraceStore,
  ScopedEventStore,
  WindowAndSchedulerStore,
} from "../ports/storage.js";
import { TriageEngine, type TriageResult } from "../triage/triage-engine.js";
import {
  resolveEffectiveChatPolicy,
  type PolicyConfig,
} from "../types/policy.js";
import type { UnifiedEvent } from "../types/primitives.js";
import {
  WindowAggregator,
  buildWindowKey,
} from "../window/window-aggregator.js";

export interface PipelineEvaluationTrace {
  readonly traceId: string;
  readonly windowKey: string;
  readonly scope: UnifiedEvent["scope"];
  readonly snapshotAtMs: number;
  readonly eventIds: readonly string[];
  readonly messageIds: readonly string[];
  readonly effectiveDecision: "act" | "observe" | "ignore";
  readonly triage: TriageResult;
  readonly deliberation?: DeliberationResult;
  readonly actionResults: ReadonlyArray<{
    readonly verdict: GateVerdict;
    readonly execution?: ExecuteActionResult;
  }>;
}

export interface ZiluPipelineOptions {
  readonly channel: ChannelAdapter;
  readonly eventStore: ScopedEventStore;
  readonly windowStore: WindowAndSchedulerStore;
  readonly outboxStore: ActionOutboxStore;
  readonly traceStore?: DecisionTraceStore;
  readonly modelClient: ModelClient;
  readonly getPolicy: () => PolicyConfig;
  readonly getPolicySha256?: () => string | undefined;
  readonly clock?: Clock;
  /** Reaction emoji added immediately when explicitly @-mentioned or DM'd (default "OnIt"). */
  readonly summonAckEmoji?: string;
  readonly traceIdFactory?: () => string;
  readonly actionIdFactory?: () => string;
  readonly onTrace?: (trace: PipelineEvaluationTrace) => void;
  readonly onUnlistedChat?: (chatId: string, kind: UnifiedEvent["kind"]) => void;
  readonly onError?: (err: unknown, context: string) => void;
}

/**
 * End-to-end P0 autonomous collaboration pipeline:
 * Event ingestion -> instant @-mention reaction -> debounced window aggregation ->
 * two-stage triage -> structured deliberation -> deterministic policy gate ->
 * freshness-checked idempotent/streaming action execution.
 */
export class ZiluPipeline {
  private readonly channel: ChannelAdapter;
  private readonly eventStore: ScopedEventStore;
  private readonly windowStore: WindowAndSchedulerStore;
  private readonly outboxStore: ActionOutboxStore;
  private readonly traceStore: DecisionTraceStore | undefined;
  private readonly getPolicy: () => PolicyConfig;
  private readonly getPolicySha256: (() => string | undefined) | undefined;
  private readonly clock: Clock;
  private readonly summonAckEmoji: string;
  private readonly traceIdFactory: () => string;
  private readonly onTrace: ((trace: PipelineEvaluationTrace) => void) | undefined;
  private readonly onUnlistedChat:
    | ((chatId: string, kind: UnifiedEvent["kind"]) => void)
    | undefined;
  private readonly onError: ((err: unknown, context: string) => void) | undefined;

  readonly ingestor: EventIngestor;
  readonly aggregator: WindowAggregator;
  readonly triage: TriageEngine;
  readonly deliberation: DeliberationEngine;
  readonly gate: PolicyGate;
  readonly executor: ActionExecutor;

  constructor(options: ZiluPipelineOptions) {
    this.channel = options.channel;
    this.eventStore = options.eventStore;
    this.windowStore = options.windowStore;
    this.outboxStore = options.outboxStore;
    this.traceStore = options.traceStore;
    this.getPolicy = options.getPolicy;
    this.getPolicySha256 = options.getPolicySha256;
    this.clock = options.clock ?? new SystemClock();
    this.summonAckEmoji = options.summonAckEmoji ?? "OnIt";
    this.traceIdFactory = options.traceIdFactory ?? (() => crypto.randomUUID());
    this.onTrace = options.onTrace;
    this.onUnlistedChat = options.onUnlistedChat;
    this.onError = options.onError;

    this.aggregator = new WindowAggregator({
      eventStore: this.eventStore,
      windowStore: this.windowStore,
      clock: this.clock,
    });
    this.triage = new TriageEngine({
      modelClient: options.modelClient,
      clock: this.clock,
    });
    this.deliberation = new DeliberationEngine({
      modelClient: options.modelClient,
    });
    this.gate = new PolicyGate({
      outboxStore: this.outboxStore,
      clock: this.clock,
    });
    this.executor = new ActionExecutor({
      channel: this.channel,
      eventStore: this.eventStore,
      outboxStore: this.outboxStore,
      modelClient: options.modelClient,
      clock: this.clock,
      ...(options.actionIdFactory !== undefined
        ? { idFactory: options.actionIdFactory }
        : {}),
    });

    this.ingestor = new EventIngestor({
      store: this.eventStore,
      clock: this.clock,
      onAcceptedEvent: async (event) => {
        await this.handleAcceptedEvent(event);
      },
      onError: (err, event) => {
        this.onError?.(err, `ingest:${event.eventId}`);
      },
    });
  }

  async handleEvent(event: UnifiedEvent): Promise<IngestResult> {
    return this.ingestor.handleEvent(event);
  }

  private async handleAcceptedEvent(event: UnifiedEvent): Promise<void> {
    const chatPolicy = resolveEffectiveChatPolicy(
      this.getPolicy(),
      event.scope.chatId,
    );
    if (event.kind === "bot.added") {
      if (!chatPolicy.enabled) {
        this.onUnlistedChat?.(event.scope.chatId, event.kind);
      }
      return;
    }

    if (event.kind !== "message.received") return;

    if (!chatPolicy.enabled || chatPolicy.mode === "off") {
      this.onUnlistedChat?.(event.scope.chatId, event.kind);
      return;
    }

    // Sub-second lightweight reaction ONLY when explicitly summoned (@-mention or DM).
    // Proactive listening stays completely silent prior to decision (D12).
    const explicitlySummoned =
      Boolean(event.mentionsBot) || Boolean(event.isDirectMessage);
    if (
      explicitlySummoned &&
      event.messageId &&
      this.channel.getCapabilities().reactions &&
      this.channel.addReaction
    ) {
      void this.channel
        .addReaction(event.messageId, this.summonAckEmoji)
        .catch((err: unknown) => {
          this.onError?.(err, `reaction_ack:${event.messageId}`);
        });
    }

    await this.aggregator.onMessageEvent(event, chatPolicy);
  }

  /**
   * Claims and executes all currently due scheduled window evaluations.
   */
  async processDueTasks(limit = 20): Promise<PipelineEvaluationTrace[]> {
    const dueTasks = await this.windowStore.claimDueTasks(
      this.clock.nowMs(),
      limit,
    );
    const traces: PipelineEvaluationTrace[] = [];

    for (const task of dueTasks) {
      try {
        if (task.kind === "evaluate_window" || task.kind === "revisit_window") {
          const trace = await this.evaluateWindowTask(
            buildWindowKey(task.scope),
            task.scope.chatId,
          );
          if (trace) {
            traces.push(trace);
            this.onTrace?.(trace);
          }
        }
      } catch (err) {
        this.onError?.(err, `task:${task.taskId}`);
      } finally {
        await this.windowStore.markTaskDone(task.taskId);
      }
    }

    return traces;
  }

  private async evaluateWindowTask(
    windowKey: string,
    chatId: string,
  ): Promise<PipelineEvaluationTrace | null> {
    const chatPolicy = resolveEffectiveChatPolicy(this.getPolicy(), chatId);
    const snapshot = await this.aggregator.prepareEvaluationSnapshot(
      windowKey,
      chatPolicy,
    );
    if (!snapshot) return null;

    const triageResult = await this.triage.evaluate(snapshot);
    if (triageResult.usage && triageResult.model) {
      await this.outboxStore.recordTokenUsage({
        scope: snapshot.scope,
        model: triageResult.model,
        inputTokens: triageResult.usage.inputTokens,
        outputTokens: triageResult.usage.outputTokens,
        recordedAtMs: this.clock.nowMs(),
      });
    }

    if (triageResult.outcome !== "escalate") {
      const trace: PipelineEvaluationTrace = {
        traceId: this.traceIdFactory(),
        windowKey,
        scope: snapshot.scope,
        snapshotAtMs: snapshot.snapshotAtMs,
        eventIds: snapshot.newEvents.map((e) => e.eventId),
        messageIds: snapshot.newEvents
          .map((e) => e.messageId)
          .filter((id): id is string => typeof id === "string"),
        effectiveDecision: triageResult.outcome,
        triage: triageResult,
        actionResults: [],
      };
      await this.persistTrace(trace);
      return trace;
    }

    const recentSent = await this.outboxStore.listRecentSentActions(
      snapshot.scope,
      5,
    );
    const recentBotTexts = recentSent.map((a) => a.content);

    const deliberationResult = await this.deliberation.deliberate(
      snapshot,
      recentBotTexts,
    );
    if (deliberationResult.usage && deliberationResult.model) {
      await this.outboxStore.recordTokenUsage({
        scope: snapshot.scope,
        model: deliberationResult.model,
        inputTokens: deliberationResult.usage.inputTokens,
        outputTokens: deliberationResult.usage.outputTokens,
        recordedAtMs: this.clock.nowMs(),
      });
    }

    const actionResults: Array<{
      readonly verdict: GateVerdict;
      readonly execution?: ExecuteActionResult;
    }> = [];

    if (deliberationResult.output.decision === "act") {
      const capabilities = this.channel.getCapabilities();
      const latestNewMsgId = [...snapshot.newEvents]
        .reverse()
        .find((e) => e.messageId)?.messageId;

      for (const action of deliberationResult.output.actions) {
        const verdict = await this.gate.evaluate({
          scope: snapshot.scope,
          policy: chatPolicy,
          capabilities,
          action,
          triggeredByImmediate: snapshot.triggeredByImmediate,
        });

        if (verdict.outcome === "allow") {
          const execution = await this.executor.execute({
            scope: snapshot.scope,
            action,
            effectiveDeliveryStyle: verdict.effectiveDeliveryStyle,
            snapshotAtMs: snapshot.snapshotAtMs,
            triggeredByImmediate: snapshot.triggeredByImmediate,
            ...(latestNewMsgId !== undefined
              ? { replyToMessageId: latestNewMsgId }
              : {}),
            ...(verdict.effectiveDeliveryStyle === "streaming_card"
              ? {
                  streamMessages: buildStreamingReplyMessages(
                    snapshot,
                    action,
                    recentBotTexts,
                  ),
                }
              : {}),
          });
          actionResults.push({ verdict, execution });
        } else {
          actionResults.push({ verdict });
        }
      }
    }

    // Schedule follow-up revisit if deliberation requested one (observe + revisitAfterSec).
    if (
      deliberationResult.output.decision === "observe" &&
      deliberationResult.output.revisitAfterSec
    ) {
      const runAtMs =
        this.clock.nowMs() + deliberationResult.output.revisitAfterSec * 1000;
      await this.windowStore.upsertScheduledTask({
        taskId: `revisit:${windowKey}:${runAtMs}`,
        dedupeKey: `revisit:${windowKey}`,
        kind: "revisit_window",
        scope: snapshot.scope,
        runAtMs,
      });
    }

    const trace: PipelineEvaluationTrace = {
      traceId: this.traceIdFactory(),
      windowKey,
      scope: snapshot.scope,
      snapshotAtMs: snapshot.snapshotAtMs,
      eventIds: snapshot.newEvents.map((e) => e.eventId),
      messageIds: snapshot.newEvents
        .map((e) => e.messageId)
        .filter((id): id is string => typeof id === "string"),
      effectiveDecision: deliberationResult.output.decision,
      triage: triageResult,
      deliberation: deliberationResult,
      actionResults,
    };
    await this.persistTrace(trace);
    return trace;
  }

  private async persistTrace(trace: PipelineEvaluationTrace): Promise<void> {
    if (!this.traceStore) return;
    const policySha256 = this.getPolicySha256?.();
    const record: DecisionTraceRecord = {
      traceId: trace.traceId,
      windowKey: trace.windowKey,
      scope: trace.scope,
      snapshotAtMs: trace.snapshotAtMs,
      ...(policySha256 !== undefined ? { policySha256 } : {}),
      eventIds: trace.eventIds,
      triageOutcome: trace.triage.outcome,
      triageStage: trace.triage.stage,
      triageReason: trace.triage.reason,
      ...(trace.triage.model !== undefined
        ? { triageModel: trace.triage.model }
        : {}),
      decisionOutcome: trace.effectiveDecision,
      ...(trace.deliberation?.output.summary !== undefined
        ? { decisionSummary: trace.deliberation.output.summary }
        : {}),
      ...(trace.deliberation?.model !== undefined
        ? { decisionModel: trace.deliberation.model }
        : {}),
      decisionFallback: trace.deliberation?.fallbackUsed ?? false,
      triagePayloadJson: JSON.stringify(trace.triage),
      ...(trace.deliberation !== undefined
        ? { deliberationPayloadJson: JSON.stringify(trace.deliberation) }
        : {}),
      gateVerdictsJson: JSON.stringify(
        trace.actionResults.map((r) => r.verdict),
      ),
      executionResultsJson: JSON.stringify(
        trace.actionResults.map((r) => r.execution ?? null),
      ),
      recordedAtMs: this.clock.nowMs(),
    };
    await this.traceStore.recordTrace(record);
  }
}
