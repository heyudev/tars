import crypto from "node:crypto";
import {
  ActionExecutor,
  type ExecuteActionResult,
} from "../actions/action-executor.js";
import {
  DeliberationEngine,
  buildHistorySummaryMessages,
  buildStreamingReplyMessages,
  type DeliberationResult,
} from "../decision/deliberation-engine.js";
import { EventIngestor, type IngestResult } from "../ingest/event-ingestor.js";
import {
  AmbientCollector,
  extractKeywordsFromEvents,
  inferIntentKnowledgeType,
  type AmbientCollectResult,
} from "../memory/ambient-collector.js";
import { PolicyGate, type GateVerdict } from "../policy/policy-gate.js";
import type { ChannelAdapter } from "../ports/channel.js";
import type { Clock } from "../ports/clock.js";
import { SystemClock } from "../ports/clock.js";
import type { ModelClient } from "../ports/llm.js";
import type { MemoryGraphStore } from "../ports/memory.js";
import {
  resolveToolPolicyDecision,
  type PendingToolConfirmation,
  type ToolConfirmationStore,
  type ToolExecutionResult,
  type ToolGateway,
  type ToolIdentityMode,
} from "../ports/tools.js";
import type {
  ActionOutboxStore,
  DecisionTraceRecord,
  DecisionTraceStore,
  ScopedEventStore,
  WindowAndSchedulerStore,
} from "../ports/storage.js";
import { TriageEngine, type TriageResult } from "../triage/triage-engine.js";
import type { KnowledgeBundle } from "../types/memory.js";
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

export interface TarsPipelineOptions {
  readonly channel: ChannelAdapter;
  readonly eventStore: ScopedEventStore;
  readonly windowStore: WindowAndSchedulerStore;
  readonly outboxStore: ActionOutboxStore;
  readonly traceStore?: DecisionTraceStore;
  readonly memoryStore?: MemoryGraphStore;
  readonly toolGateway?: ToolGateway;
  readonly toolConfirmationStore?: ToolConfirmationStore;
  readonly modelClient: ModelClient;
  readonly getPolicy: () => PolicyConfig;
  readonly getPolicySha256?: () => string | undefined;
  readonly clock?: Clock;
  /** Reaction emoji added immediately when explicitly @-mentioned or DM'd (default "OnIt"). */
  readonly summonAckEmoji?: string;
  /**
   * When true, explicit @-mentions and DMs skip the blocking JSON deliberation round-trip
   * and go straight through PolicyGate into streaming card generation for sub-2s TTFT.
   */
  readonly fastStreamDirectSummons?: boolean;
  readonly traceIdFactory?: () => string;
  readonly actionIdFactory?: () => string;
  readonly onTrace?: (trace: PipelineEvaluationTrace) => void;
  readonly onUnlistedChat?: (chatId: string, kind: UnifiedEvent["kind"]) => void;
  readonly onBotJoined?: (info: {
    readonly chatId: string;
    readonly historyCount: number;
    readonly onboardingCardSent: boolean;
  }) => void;
  readonly onAmbientCollected?: (info: {
    readonly chatId: string;
    readonly result: AmbientCollectResult;
  }) => void;
  readonly onError?: (err: unknown, context: string) => void;
}

/**
 * End-to-end P0 autonomous collaboration pipeline:
 * Event ingestion -> instant @-mention reaction -> debounced window aggregation ->
 * two-stage triage -> structured deliberation -> deterministic policy gate ->
 * freshness-checked idempotent/streaming action execution.
 */
export class TarsPipeline {
  private readonly channel: ChannelAdapter;
  private readonly eventStore: ScopedEventStore;
  private readonly windowStore: WindowAndSchedulerStore;
  private readonly outboxStore: ActionOutboxStore;
  private readonly traceStore: DecisionTraceStore | undefined;
  private readonly memoryStore: MemoryGraphStore | undefined;
  private readonly toolGateway: ToolGateway | undefined;
  private readonly toolConfirmationStore: ToolConfirmationStore | undefined;
  private readonly getPolicy: () => PolicyConfig;
  private readonly getPolicySha256: (() => string | undefined) | undefined;
  private readonly clock: Clock;
  private readonly summonAckEmoji: string;
  private readonly fastStreamDirectSummons: boolean;
  private readonly traceIdFactory: () => string;
  private readonly onTrace: ((trace: PipelineEvaluationTrace) => void) | undefined;
  private readonly onUnlistedChat:
    | ((chatId: string, kind: UnifiedEvent["kind"]) => void)
    | undefined;
  private readonly onBotJoined:
    | ((info: {
        readonly chatId: string;
        readonly historyCount: number;
        readonly onboardingCardSent: boolean;
      }) => void)
    | undefined;
  private readonly onAmbientCollected:
    | ((info: {
        readonly chatId: string;
        readonly result: AmbientCollectResult;
      }) => void)
    | undefined;
  private readonly onError: ((err: unknown, context: string) => void) | undefined;

  readonly ingestor: EventIngestor;
  readonly aggregator: WindowAggregator;
  readonly triage: TriageEngine;
  readonly deliberation: DeliberationEngine;
  readonly gate: PolicyGate;
  readonly executor: ActionExecutor;
  readonly ambientCollector: AmbientCollector | undefined;

  constructor(options: TarsPipelineOptions) {
    this.channel = options.channel;
    this.eventStore = options.eventStore;
    this.windowStore = options.windowStore;
    this.outboxStore = options.outboxStore;
    this.traceStore = options.traceStore;
    this.memoryStore = options.memoryStore;
    this.toolGateway = options.toolGateway;
    this.toolConfirmationStore = options.toolConfirmationStore;
    this.getPolicy = options.getPolicy;
    this.getPolicySha256 = options.getPolicySha256;
    this.clock = options.clock ?? new SystemClock();
    this.summonAckEmoji = options.summonAckEmoji ?? "OnIt";
    this.fastStreamDirectSummons = options.fastStreamDirectSummons ?? false;
    this.traceIdFactory = options.traceIdFactory ?? (() => crypto.randomUUID());
    this.onTrace = options.onTrace;
    this.onUnlistedChat = options.onUnlistedChat;
    this.onBotJoined = options.onBotJoined;
    this.onAmbientCollected = options.onAmbientCollected;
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
    this.ambientCollector = this.memoryStore
      ? new AmbientCollector({
          memoryStore: this.memoryStore,
          modelClient: options.modelClient,
          clock: this.clock,
        })
      : undefined;

    this.ingestor = new EventIngestor({
      store: this.eventStore,
      clock: this.clock,
      onCardActionAck: (event) => this.buildCardActionAck(event),
      onAcceptedEvent: async (event) => {
        await this.handleAcceptedEvent(event);
      },
      onError: (err, event) => {
        this.onError?.(err, `ingest:${event.eventId}`);
      },
    });
  }

  private getBotName(): string {
    return this.channel.getBotDisplayName?.()?.trim() || "AI 助手";
  }

  async handleEvent(event: UnifiedEvent): Promise<IngestResult> {
    return this.ingestor.handleEvent(event);
  }

  private buildCardActionAck(event: UnifiedEvent) {
    switch (event.cardActionKey) {
      case "onboarding_summarize":
        return {
          toast: {
            type: "info" as const,
            content: "正在基于近期群记录梳理待办与建议…",
          },
          immediateStatusText: "梳理中…",
        };
      case "onboarding_dismiss":
        return {
          toast: {
            type: "success" as const,
            content: "好的，将保持静默观察。",
          },
        };
      case "feedback_helpful":
        return {
          toast: { type: "success" as const, content: "感谢反馈！" },
        };
      case "mark_resolved":
        return {
          toast: { type: "success" as const, content: "已记录为已解决。" },
        };
      case "feedback_noisy":
        return {
          toast: { type: "info" as const, content: "收到，后续会更克制。" },
        };
      case "tool_confirm":
        return {
          toast: { type: "info" as const, content: "已确认，正在执行操作…" },
          immediateStatusText: "执行中…",
        };
      case "tool_cancel":
        return {
          toast: { type: "info" as const, content: "已取消该操作。" },
        };
      default:
        return undefined;
    }
  }

  private async handleAcceptedEvent(event: UnifiedEvent): Promise<void> {
    if (event.kind === "bot.added") {
      await this.handleBotAdded(event);
      return;
    }

    if (event.kind === "card.action") {
      await this.handleCardAction(event);
      return;
    }

    if (event.kind !== "message.received") return;

    const chatPolicy = resolveEffectiveChatPolicy(
      this.getPolicy(),
      event.scope.chatId,
      { isDirectMessage: Boolean(event.isDirectMessage) },
    );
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

  private async handleBotAdded(event: UnifiedEvent): Promise<void> {
    const chatPolicy = resolveEffectiveChatPolicy(
      this.getPolicy(),
      event.scope.chatId,
      { isDirectMessage: Boolean(event.isDirectMessage) },
    );
    if (!chatPolicy.enabled || chatPolicy.mode === "off") {
      this.onUnlistedChat?.(event.scope.chatId, event.kind);
      return;
    }

    let historyCount = 0;
    let backfilledEvents: UnifiedEvent[] = [];
    if (chatPolicy.onJoin.backfillHistory && this.channel.fetchRecentHistory) {
      const sinceMs =
        this.clock.nowMs() -
        chatPolicy.onJoin.historyLookbackHours * 60 * 60 * 1000;
      try {
        backfilledEvents = await this.channel.fetchRecentHistory({
          scope: event.scope,
          limit: chatPolicy.onJoin.historyLimit,
          sinceMs,
        });
        for (const histEvt of backfilledEvents) {
          await this.eventStore.recordEventIfNew(histEvt);
          historyCount += 1;
        }
      } catch (err) {
        this.onError?.(err, `bot_join_backfill:${event.scope.chatId}`);
      }
    }

    // Silently seed the knowledge graph from backfilled history (no group messages sent).
    if (this.ambientCollector && backfilledEvents.length > 0) {
      const resolvedName = event.text ?? chatPolicy.name;
      const collectPolicy =
        resolvedName !== undefined
          ? { ...chatPolicy, name: resolvedName }
          : chatPolicy;
      void this.runAmbientCollect(event.scope, backfilledEvents, collectPolicy);
    }

    let onboardingCardSent = false;
    const cardTarget = chatPolicy.onJoin.onboardingCard;
    if (cardTarget !== "none" && this.channel.sendOnboardingCard) {
      const hasInviter =
        Boolean(event.actor.id) && event.actor.id !== "unknown";
      const targetKind =
        cardTarget === "dm_inviter" && hasInviter ? "dm" : cardTarget === "chat" ? "chat" : null;
      const targetId =
        targetKind === "dm"
          ? event.actor.id
          : targetKind === "chat"
            ? event.scope.chatId
            : null;

      if (targetKind && targetId) {
        try {
          const chatName = event.text ?? chatPolicy.name;
          const botName = this.channel.getBotDisplayName?.()?.trim();
          await this.channel.sendOnboardingCard({
            scope: event.scope,
            targetKind,
            targetId,
            ...(botName ? { botName } : {}),
            ...(chatName !== undefined ? { chatName } : {}),
            historyCount,
            mode: chatPolicy.mode,
          });
          onboardingCardSent = true;
        } catch (err) {
          this.onError?.(err, `bot_join_onboarding:${event.scope.chatId}`);
        }
      }
    }

    this.onBotJoined?.({
      chatId: event.scope.chatId,
      historyCount,
      onboardingCardSent,
    });
  }

  /**
   * Executes an IM skill/tool under deterministic hybrid identity & L2 confirmation policy.
   * - L1 read tools run immediately (using `bot` in groups, `user` only for privileged admins in DM/Web).
   * - L2 write tools send an interactive confirmation card by default (with TTL), unless allowlisted.
   */
  async proposeOrExecuteTool(input: {
    readonly scope: UnifiedEvent["scope"];
    readonly actorId: string;
    readonly isDirectMessage: boolean;
    readonly isWebAdmin?: boolean;
    readonly toolName: string;
    readonly args: Readonly<Record<string, unknown>>;
    readonly summary: string;
    readonly requestedIdentity?: ToolIdentityMode;
    readonly replyToMessageId?: string;
  }): Promise<
    | { readonly status: "executed"; readonly result: ToolExecutionResult }
    | {
        readonly status: "awaiting_confirmation";
        readonly confirmation: PendingToolConfirmation;
      }
    | { readonly status: "rejected"; readonly reason: string }
  > {
    if (!this.toolGateway) {
      return { status: "rejected", reason: "tool_gateway_not_configured" };
    }
    const spec = this.toolGateway
      .listTools()
      .find((t) => t.name === input.toolName);
    if (!spec) {
      return { status: "rejected", reason: `unknown_tool:${input.toolName}` };
    }

    const chatPolicy = resolveEffectiveChatPolicy(
      this.getPolicy(),
      input.scope.chatId,
    );
    const decision = resolveToolPolicyDecision({
      tool: spec,
      scope: input.scope,
      actorId: input.actorId,
      isDirectMessage: input.isDirectMessage,
      ...(input.isWebAdmin !== undefined
        ? { isWebAdmin: input.isWebAdmin }
        : {}),
      ...(input.requestedIdentity !== undefined
        ? { requestedIdentity: input.requestedIdentity }
        : {}),
      toolsEnabled: chatPolicy.tools.enabled,
      privilegedUserOpenIds: chatPolicy.tools.privilegedUserOpenIds,
      autoExecuteL2Tools: chatPolicy.tools.autoExecuteL2Tools,
    });

    if (!decision.allowed) {
      return { status: "rejected", reason: decision.reason };
    }

    if (decision.requireConfirmation && !input.isWebAdmin) {
      const nowMs = this.clock.nowMs();
      const confirmationId = `conf_${crypto.randomUUID().slice(0, 12)}`;
      const expiresAtMs = nowMs + chatPolicy.tools.confirmationTtlMs;
      let sentMessageId: string | undefined;
      if (this.channel.sendToolConfirmationCard) {
        const sent = await this.channel.sendToolConfirmationCard({
          scope: input.scope,
          confirmationId,
          toolName: spec.name,
          toolLabel: spec.label,
          identity: decision.identity,
          summary: input.summary,
          expiresAtMs,
          ...(input.replyToMessageId !== undefined
            ? { replyToMessageId: input.replyToMessageId }
            : {}),
        });
        sentMessageId = sent.messageId || undefined;
      }

      const record: PendingToolConfirmation = {
        confirmationId,
        workspaceId: input.scope.workspaceId,
        chatId: input.scope.chatId,
        ...(sentMessageId !== undefined ? { messageId: sentMessageId } : {}),
        requestedByActorId: input.actorId,
        toolName: spec.name,
        args: input.args,
        summary: input.summary,
        identity: decision.identity,
        status: "awaiting",
        expiresAtMs,
        createdAtMs: nowMs,
        updatedAtMs: nowMs,
      };
      if (this.toolConfirmationStore) {
        await this.toolConfirmationStore.createConfirmation(record);
      }
      return { status: "awaiting_confirmation", confirmation: record };
    }

    const result = await this.toolGateway.execute({
      toolName: spec.name,
      args: input.args,
      identity: decision.identity,
    });
    return { status: "executed", result };
  }

  private async handleCardAction(event: UnifiedEvent): Promise<void> {
    if (
      event.cardActionKey === "tool_confirm" ||
      event.cardActionKey === "tool_cancel"
    ) {
      await this.handleToolConfirmationCallback(event);
      return;
    }

    if (event.cardActionKey !== "onboarding_summarize") {
      return;
    }

    const rawTargetChatId = event.cardActionValue?.target_chat_id;
    const targetChatId =
      typeof rawTargetChatId === "string" && rawTargetChatId.trim()
        ? rawTargetChatId
        : event.scope.chatId;

    const targetPolicy = resolveEffectiveChatPolicy(
      this.getPolicy(),
      targetChatId,
    );
    if (!targetPolicy.enabled || targetPolicy.mode === "off") {
      return;
    }

    const sinceMs =
      this.clock.nowMs() -
      targetPolicy.onJoin.historyLookbackHours * 60 * 60 * 1000;
    const historyEvents = await this.eventStore.listEventsByScope(
      {
        workspaceId: event.scope.workspaceId,
        channel: event.scope.channel,
        chatId: targetChatId,
      },
      {
        sinceMs,
        limit: targetPolicy.onJoin.historyLimit,
        includeAllThreads: true,
        recent: true,
      },
    );

    const capabilities = this.channel.getCapabilities();
    const deliveryStyle = capabilities.streamingCard
      ? "streaming_card"
      : "short_reply";

    const botName = this.getBotName();
    const messageEvents = historyEvents.filter(
      (e) => e.kind === "message.received" && Boolean(e.text?.trim()),
    );
    const emptyText = `目前本地尚未同步到该群的近期历史消息，暂时无法梳理未闭环事项；后续新消息产生后可以随时 @${botName} 让我整理。`;

    await this.executor.execute({
      scope: event.scope,
      action: {
        type: "post_in_chat",
        level: "L1",
        target: event.scope.chatId,
        deliveryStyle: messageEvents.length > 0 ? deliveryStyle : "short_reply",
        content:
          messageEvents.length > 0
            ? "基于近期群聊记录梳理主要讨论、疑似未闭环事项与下一步建议。"
            : emptyText,
        itemRef: null,
      },
      effectiveDeliveryStyle:
        messageEvents.length > 0 ? deliveryStyle : "short_reply",
      snapshotAtMs: this.clock.nowMs(),
      triggeredByImmediate: true,
      ...(event.messageId !== undefined
        ? { replyToMessageId: event.messageId }
        : {}),
      replyInThread: false,
      ...(messageEvents.length > 0 && deliveryStyle === "streaming_card"
        ? {
            streamMessages: buildHistorySummaryMessages({
              botName,
              ...(targetPolicy.name !== undefined
                ? { chatName: targetPolicy.name }
                : {}),
              historyEvents: messageEvents,
              policy: targetPolicy,
            }),
          }
        : {}),
    });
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
    const initialPolicy = resolveEffectiveChatPolicy(this.getPolicy(), chatId);
    const rawSnapshot = await this.aggregator.prepareEvaluationSnapshot(
      windowKey,
      initialPolicy,
    );
    if (!rawSnapshot) return null;

    const isDirectMessage =
      rawSnapshot.newEvents.some((e) => Boolean(e.isDirectMessage)) ||
      rawSnapshot.recentContextEvents.some((e) => Boolean(e.isDirectMessage));
    const chatPolicy = isDirectMessage
      ? resolveEffectiveChatPolicy(this.getPolicy(), chatId, {
          isDirectMessage: true,
        })
      : initialPolicy;
    const snapshot = isDirectMessage
      ? { ...rawSnapshot, policy: chatPolicy }
      : rawSnapshot;

    const botName = this.getBotName();
    const triageResult = await this.triage.evaluate(snapshot, botName);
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
      // Dual-track ambient learning: even when Tars stays silent, silently absorb useful facts into memory graph.
      if (this.ambientCollector) {
        await this.runAmbientCollect(
          snapshot.scope,
          snapshot.newEvents,
          chatPolicy,
        );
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
        effectiveDecision: triageResult.outcome,
        triage: triageResult,
        actionResults: [],
      };
      await this.persistTrace(trace);
      return trace;
    }

    let memoryGraph: KnowledgeBundle | undefined;
    if (this.memoryStore) {
      const fullPolicy = this.getPolicy();
      const enabledChats = Object.entries(fullPolicy.chats)
        .filter(([, cfg]) => cfg.enabled && (cfg.mode ?? fullPolicy.defaults.mode) !== "off")
        .map(([id, cfg]) => ({
          chatId: id,
          name: cfg.name ?? id,
          mode: cfg.mode ?? fullPolicy.defaults.mode,
        }));
      const intentType = inferIntentKnowledgeType(snapshot.newEvents);
      memoryGraph = await this.memoryStore.queryKnowledgeBundleForChat({
        workspaceId: snapshot.scope.workspaceId,
        chatId: snapshot.scope.chatId,
        readableSpaces: chatPolicy.memorySpaces.readableSpaces,
        enabledChats,
        keywords: extractKeywordsFromEvents([
          ...snapshot.recentContextEvents.slice(-5),
          ...snapshot.newEvents,
        ]),
        ...(intentType !== undefined ? { intentType } : {}),
        entityLimit: 25,
        memoryLimit: 14,
        nowMs: this.clock.nowMs(),
      });
    }

    const referencedDocs = await this.fetchReferencedDocsForSnapshot(
      snapshot.scope,
      snapshot.newEvents,
      chatPolicy,
    );

    const recentSent = await this.outboxStore.listRecentSentActions(
      snapshot.scope,
      5,
    );
    const recentBotTexts = recentSent.map((a) => a.content);

    const isDirectSummon = snapshot.newEvents.some(
      (e) => Boolean(e.mentionsBot) || Boolean(e.isDirectMessage),
    );
    const latestNewMsgId = [...snapshot.newEvents]
      .reverse()
      .find((e) => e.messageId)?.messageId;

    let deliberationResult: DeliberationResult;
    if (this.fastStreamDirectSummons && isDirectSummon) {
      const capabilities = this.channel.getCapabilities();
      deliberationResult = {
        output: {
          decision: "act",
          summary: "Direct @-mention or DM fast-stream response",
          assessment: {
            value: "Directly requested by teammate",
            responsibility: "Explicitly summoned",
            contextSufficiency: "Evaluated during streaming reply",
            timing: "Immediate",
            risk: "Low (L1 direct reply)",
          },
          evidence: snapshot.newEvents
            .map((e) => e.messageId ?? e.eventId)
            .slice(-3),
          actions: [
            {
              type: "reply_in_thread",
              level: "L1",
              target: snapshot.scope.threadId ?? snapshot.scope.chatId,
              deliveryStyle: capabilities.streamingCard
                ? "streaming_card"
                : "short_reply",
              content:
                "Directly answer the teammate's question clearly and concisely based on the conversation and static background.",
              itemRef: null,
            },
          ],
          revisitAfterSec: null,
        },
        fallbackUsed: false,
      };
    } else {
      deliberationResult = await this.deliberation.deliberate(
        snapshot,
        recentBotTexts,
        botName,
        memoryGraph,
        referencedDocs,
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
    }

    const actionResults: Array<{
      readonly verdict: GateVerdict;
      readonly execution?: ExecuteActionResult;
    }> = [];

    if (deliberationResult.output.decision === "act") {
      const capabilities = this.channel.getCapabilities();

      for (const action of deliberationResult.output.actions) {
        const verdict = await this.gate.evaluate({
          scope: snapshot.scope,
          policy: chatPolicy,
          capabilities,
          action,
          triggeredByImmediate: snapshot.triggeredByImmediate,
        });

        if (verdict.outcome === "allow") {
          const replyInThread =
            chatPolicy.replyMode === "thread" ||
            Boolean(snapshot.scope.threadId);
          const execution = await this.executor.execute({
            scope: snapshot.scope,
            action,
            effectiveDeliveryStyle: verdict.effectiveDeliveryStyle,
            snapshotAtMs: snapshot.snapshotAtMs,
            triggeredByImmediate: snapshot.triggeredByImmediate,
            replyInThread,
            ...(latestNewMsgId !== undefined
              ? { replyToMessageId: latestNewMsgId }
              : {}),
            ...(verdict.effectiveDeliveryStyle === "streaming_card"
              ? {
                  streamMessages: buildStreamingReplyMessages(
                    snapshot,
                    action,
                    recentBotTexts,
                    botName,
                    memoryGraph,
                    referencedDocs,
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

    // Dual-track ambient collection after main response so TTFT is unaffected.
    if (this.ambientCollector) {
      await this.runAmbientCollect(
        snapshot.scope,
        snapshot.newEvents,
        chatPolicy,
      );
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

  private async runAmbientCollect(
    scope: UnifiedEvent["scope"],
    events: readonly UnifiedEvent[],
    policy: ReturnType<typeof resolveEffectiveChatPolicy>,
  ): Promise<void> {
    if (!this.ambientCollector) return;
    try {
      const result = await this.ambientCollector.collectFromEvents({
        scope,
        events,
        policy,
        botName: this.getBotName(),
      });
      if (result.usage && result.model) {
        await this.outboxStore.recordTokenUsage({
          scope,
          model: result.model,
          inputTokens: result.usage.inputTokens,
          outputTokens: result.usage.outputTokens,
          recordedAtMs: this.clock.nowMs(),
        });
      }
      this.onAmbientCollected?.({ chatId: scope.chatId, result });
    } catch (err) {
      this.onError?.(err, `ambient_collect:${scope.chatId}`);
    }
  }

  private async handleToolConfirmationCallback(
    event: UnifiedEvent,
  ): Promise<void> {
    const rawId = event.cardActionValue?.confirmation_id;
    const confirmationId = typeof rawId === "string" ? rawId.trim() : "";
    if (!confirmationId || !this.toolConfirmationStore || !this.toolGateway) {
      return;
    }

    const record =
      await this.toolConfirmationStore.getConfirmation(confirmationId);
    if (!record || record.status !== "awaiting") return;

    const nowMs = this.clock.nowMs();
    if (event.cardActionKey === "tool_cancel") {
      await this.toolConfirmationStore.updateConfirmation(confirmationId, {
        status: "cancelled",
        updatedAtMs: nowMs,
      });
      return;
    }

    if (nowMs > record.expiresAtMs) {
      await this.toolConfirmationStore.updateConfirmation(confirmationId, {
        status: "expired",
        updatedAtMs: nowMs,
      });
      await this.executor.execute({
        scope: event.scope,
        action: {
          type: "reply_in_thread",
          level: "L1",
          target: event.scope.chatId,
          deliveryStyle: "short_reply",
          content: `该操作确认卡片已过期（${record.toolName}），未执行任何变更；如需继续请重新发起。`,
          itemRef: null,
        },
        effectiveDeliveryStyle: "short_reply",
        snapshotAtMs: nowMs,
        triggeredByImmediate: true,
        ...(event.messageId !== undefined
          ? { replyToMessageId: event.messageId }
          : {}),
        replyInThread: false,
      });
      return;
    }

    const result = await this.toolGateway.execute({
      toolName: record.toolName,
      args: record.args,
      identity: record.identity,
    });
    await this.toolConfirmationStore.updateConfirmation(confirmationId, {
      status: result.ok ? "executed" : "failed",
      resultJson: JSON.stringify(result),
      updatedAtMs: this.clock.nowMs(),
    });

    const feedbackText = result.ok
      ? `✅ 已执行「${record.toolName}」：${result.summary}${result.textExcerpt ? `\n\n${result.textExcerpt.slice(0, 500)}` : ""}`
      : `❌ 执行「${record.toolName}」失败：${result.error ?? result.summary}${result.degradedReason ? `\n建议：${result.degradedReason}` : ""}`;

    await this.executor.execute({
      scope: event.scope,
      action: {
        type: "reply_in_thread",
        level: "L1",
        target: event.scope.chatId,
        deliveryStyle: "short_reply",
        content: feedbackText,
        itemRef: null,
      },
      effectiveDeliveryStyle: "short_reply",
      snapshotAtMs: this.clock.nowMs(),
      triggeredByImmediate: true,
      ...(event.messageId !== undefined
        ? { replyToMessageId: event.messageId }
        : {}),
      replyInThread: false,
    });
  }

  private async fetchReferencedDocsForSnapshot(
    scope: UnifiedEvent["scope"],
    events: readonly UnifiedEvent[],
    policy: ReturnType<typeof resolveEffectiveChatPolicy>,
  ): Promise<string | undefined> {
    if (
      !this.toolGateway ||
      !policy.tools.enabled ||
      !policy.tools.autoFetchFeishuLinks
    ) {
      return undefined;
    }
    const docSpec = this.toolGateway
      .listTools()
      .find((t) => t.name === "feishu_doc_fetch");
    if (!docSpec) return undefined;

    const urls = new Set<string>();
    let latestEvent: UnifiedEvent | undefined;
    for (const evt of events) {
      if (!evt.text) continue;
      const matches = evt.text.match(
        /https?:\/\/[A-Za-z0-9.-]+\.(?:feishu\.cn|larksuite\.com|larkoffice\.com)\/(?:docx|wiki)\/[A-Za-z0-9]+/g,
      );
      if (matches && matches.length > 0) {
        latestEvent = evt;
        for (const m of matches) {
          urls.add(m);
          if (urls.size >= 2) break;
        }
      }
      if (urls.size >= 2) break;
    }
    if (urls.size === 0 || !latestEvent) return undefined;

    const decision = resolveToolPolicyDecision({
      tool: docSpec,
      scope,
      actorId: latestEvent.actor.id,
      isDirectMessage: Boolean(latestEvent.isDirectMessage),
      toolsEnabled: policy.tools.enabled,
      privilegedUserOpenIds: policy.tools.privilegedUserOpenIds,
      autoExecuteL2Tools: policy.tools.autoExecuteL2Tools,
    });
    if (!decision.allowed) return undefined;

    const snippets: string[] = [];
    for (const url of urls) {
      const res = await this.toolGateway.execute({
        toolName: "feishu_doc_fetch",
        args: { doc: url },
        identity: decision.identity,
        timeoutMs: 12_000,
      });
      if (res.ok && res.textExcerpt) {
        snippets.push(
          `[Document ${url} (via ${res.identityUsed})]\n${res.textExcerpt.slice(0, 2500)}`,
        );
      } else {
        snippets.push(
          `[Document ${url} UNAVAILABLE via ${res.identityUsed}: ${res.error ?? "permission denied"} — inform teammates honestly if they ask about it]`,
        );
      }
    }
    return snippets.length > 0 ? snippets.join("\n\n") : undefined;
  }
}
