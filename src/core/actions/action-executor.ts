import crypto from "node:crypto";
import type { ChannelAdapter } from "../ports/channel.js";
import type { Clock } from "../ports/clock.js";
import { SystemClock } from "../ports/clock.js";
import type { ModelClient, ModelMessage } from "../ports/llm.js";
import type {
  ActionOutboxStore,
  OutboxActionRecord,
  ScopedEventStore,
} from "../ports/storage.js";
import type { DeliveryStyle, ProposedAction } from "../types/decision.js";
import type { Scope } from "../types/primitives.js";

const FEISHU_DEDUP_WINDOW_MS = 60 * 60 * 1000; // 1 hour (D11)

export interface ExecuteActionInput {
  readonly scope: Scope;
  readonly action: ProposedAction;
  readonly effectiveDeliveryStyle: DeliveryStyle;
  readonly snapshotAtMs: number;
  readonly triggeredByImmediate: boolean;
  readonly replyToMessageId?: string;
  readonly replyInThread?: boolean;
  /** Optional prompt messages used when streaming long replies via ModelClient.generateStream. */
  readonly streamMessages?: readonly ModelMessage[];
  readonly streamTimeoutMs?: number;
}

export interface ExecuteActionResult {
  readonly actionId: string;
  readonly status: OutboxActionRecord["status"];
  readonly externalMessageId?: string;
  readonly reason?: string;
}

export interface ActionExecutorOptions {
  readonly channel: ChannelAdapter;
  readonly eventStore: ScopedEventStore;
  readonly outboxStore: ActionOutboxStore;
  readonly modelClient?: ModelClient;
  readonly clock?: Clock;
  readonly maxSendRetries?: number;
  readonly idFactory?: () => string;
}

function isAmbiguousTransportError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    err.name === "TimeoutError" ||
    err.name === "AbortError" ||
    msg.includes("timeout") ||
    msg.includes("econnreset") ||
    msg.includes("etimedout") ||
    msg.includes("socket hang up") ||
    msg.includes("network")
  );
}

/**
 * Executes gate-approved actions through a durable outbox with:
 * - Pre-send Freshness Check (cancels stale proactive drafts when new messages arrived)
 * - Idempotent `uuid` retries strictly bounded within Feishu's 1-hour deduplication window
 * - Native streaming card execution via ChannelAdapter.openStreamSession when enabled
 */
export class ActionExecutor {
  private readonly channel: ChannelAdapter;
  private readonly eventStore: ScopedEventStore;
  private readonly outboxStore: ActionOutboxStore;
  private readonly modelClient: ModelClient | undefined;
  private readonly clock: Clock;
  private readonly maxSendRetries: number;
  private readonly idFactory: () => string;

  constructor(options: ActionExecutorOptions) {
    this.channel = options.channel;
    this.eventStore = options.eventStore;
    this.outboxStore = options.outboxStore;
    this.modelClient = options.modelClient;
    this.clock = options.clock ?? new SystemClock();
    this.maxSendRetries = options.maxSendRetries ?? 1;
    this.idFactory = options.idFactory ?? (() => crypto.randomUUID());
  }

  async execute(input: ExecuteActionInput): Promise<ExecuteActionResult> {
    const createdAtMs = this.clock.nowMs();
    const actionId = this.idFactory();
    // Standard UUID (36 chars) satisfies Feishu's <= 50-char `uuid` constraint.
    const idempotencyKey = actionId.slice(0, 50);

    const record: OutboxActionRecord = {
      actionId,
      idempotencyKey,
      scope: input.scope,
      actionType: input.action.type,
      level: input.action.level,
      deliveryStyle: input.effectiveDeliveryStyle,
      target: input.action.target,
      content: input.action.content,
      ...(input.replyToMessageId !== undefined
        ? { replyToMessageId: input.replyToMessageId }
        : {}),
      proactive: !input.triggeredByImmediate,
      status: "pending",
      createdAtMs,
      updatedAtMs: createdAtMs,
    };

    await this.outboxStore.createAction(record);

    // Pre-send Freshness Check (D12): cancel proactive drafts if new messages arrived
    // in the same scope after the evaluation snapshot.
    if (!input.triggeredByImmediate) {
      const latestEventMs = await this.eventStore.getLatestEventTimeMs(
        input.scope,
      );
      if (latestEventMs !== null && latestEventMs > input.snapshotAtMs) {
        await this.outboxStore.updateActionStatus(actionId, {
          status: "cancelled",
          updatedAtMs: this.clock.nowMs(),
          error: "stale_context_new_messages",
        });
        return {
          actionId,
          status: "cancelled",
          reason: "stale_context_new_messages",
        };
      }
    }

    await this.outboxStore.updateActionStatus(actionId, {
      status: "sending",
      updatedAtMs: this.clock.nowMs(),
    });

    // Streaming card path when supported by the channel adapter.
    if (
      input.effectiveDeliveryStyle === "streaming_card" &&
      this.channel.openStreamSession
    ) {
      return this.executeStreamingCard(record, input);
    }

    // Standard idempotent outbox send path.
    let lastErr: unknown;
    for (let attempt = 0; attempt <= this.maxSendRetries; attempt++) {
      const nowMs = this.clock.nowMs();
      if (attempt > 0 && nowMs - createdAtMs >= FEISHU_DEDUP_WINDOW_MS) {
        await this.outboxStore.updateActionStatus(actionId, {
          status: "unknown",
          updatedAtMs: nowMs,
          error: "dedup_window_expired_after_ambiguous_error",
        });
        return {
          actionId,
          status: "unknown",
          reason: "dedup_window_expired_after_ambiguous_error",
        };
      }

      try {
        const res = await this.channel.sendAction({
          actionId,
          idempotencyKey,
          scope: input.scope,
          action: {
            ...input.action,
            deliveryStyle: input.effectiveDeliveryStyle,
          },
          ...(input.replyToMessageId !== undefined
            ? { replyToMessageId: input.replyToMessageId }
            : {}),
          ...(input.replyInThread !== undefined
            ? { replyInThread: input.replyInThread }
            : {}),
        });

        const sentAtMs = this.clock.nowMs();
        await this.outboxStore.updateActionStatus(actionId, {
          status: "sent",
          updatedAtMs: sentAtMs,
          sentAtMs,
          externalMessageId: res.messageId,
        });
        return {
          actionId,
          status: "sent",
          externalMessageId: res.messageId,
        };
      } catch (err) {
        lastErr = err;
        const ambiguous = isAmbiguousTransportError(err);
        if (!ambiguous) {
          const msg = err instanceof Error ? err.message : String(err);
          await this.outboxStore.updateActionStatus(actionId, {
            status: "failed",
            updatedAtMs: this.clock.nowMs(),
            error: msg,
          });
          return { actionId, status: "failed", reason: msg };
        }
      }
    }

    const msg = lastErr instanceof Error ? lastErr.message : String(lastErr);
    await this.outboxStore.updateActionStatus(actionId, {
      status: "unknown",
      updatedAtMs: this.clock.nowMs(),
      error: msg,
    });
    return { actionId, status: "unknown", reason: msg };
  }

  private async executeStreamingCard(
    record: OutboxActionRecord,
    input: ExecuteActionInput,
  ): Promise<ExecuteActionResult> {
    const openStream = this.channel.openStreamSession;
    if (!openStream) {
      throw new Error("Channel does not implement openStreamSession");
    }

    let session: Awaited<ReturnType<typeof openStream>> | null = null;
    try {
      session = await openStream.call(this.channel, {
        actionId: record.actionId,
        scope: input.scope,
        ...(input.replyToMessageId !== undefined
          ? { replyToMessageId: input.replyToMessageId }
          : {}),
        ...(input.replyInThread !== undefined
          ? { replyInThread: input.replyInThread }
          : {}),
      });

      let fullText = "";
      if (this.modelClient && input.streamMessages) {
        for await (const delta of this.modelClient.generateStream({
          tier: "decision",
          messages: input.streamMessages,
          timeoutMs: input.streamTimeoutMs ?? 120_000,
        })) {
          fullText += delta;
          await session.pushDelta(delta);
        }
      }

      // If no stream messages were supplied or stream yielded empty, fall back to drafted content.
      if (!fullText.trim()) {
        fullText = input.action.content;
        await session.pushDelta(fullText);
      }

      const finalized = await session.finalize(fullText, {
        attachFeedbackBar: true,
      });

      const sentAtMs = this.clock.nowMs();
      await this.outboxStore.updateActionStatus(record.actionId, {
        status: "sent",
        updatedAtMs: sentAtMs,
        content: fullText,
        sentAtMs,
        externalMessageId: finalized.messageId,
      });
      return {
        actionId: record.actionId,
        status: "sent",
        externalMessageId: finalized.messageId,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (session) {
        try {
          await session.abort(msg);
        } catch {
          // Best-effort card cleanup.
        }
      }
      await this.outboxStore.updateActionStatus(record.actionId, {
        status: "failed",
        updatedAtMs: this.clock.nowMs(),
        error: msg,
      });
      return { actionId: record.actionId, status: "failed", reason: msg };
    }
  }
}
