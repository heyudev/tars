import type {
  ActionLevel,
  ActionType,
  DeliveryStyle,
} from "../types/decision.js";
import type { Scope, UnifiedEvent } from "../types/primitives.js";

export type WindowStatus = "open" | "evaluating" | "evaluated";

export interface DiscussionWindow {
  readonly windowKey: string;
  readonly scope: Scope;
  readonly firstEventAtMs: number;
  readonly lastEventAtMs: number;
  readonly nextEvalAtMs: number;
  readonly lastEvaluatedAtMs: number | null;
  readonly status: WindowStatus;
}

export type ScheduledTaskKind =
  | "evaluate_window"
  | "revisit_window"
  | "followup_item"
  | "expire_l2"
  | "expire_item";

export type ScheduledTaskStatus = "pending" | "running" | "done" | "cancelled";

export interface ScheduledTask {
  readonly taskId: string;
  readonly dedupeKey: string;
  readonly kind: ScheduledTaskKind;
  readonly scope: Scope;
  readonly runAtMs: number;
  readonly status: ScheduledTaskStatus;
  readonly payloadJson?: string;
}

export type OutboxActionStatus =
  | "pending"
  | "awaiting_confirmation"
  | "sending"
  | "sent"
  | "failed"
  | "unknown"
  | "cancelled";

export interface OutboxActionRecord {
  readonly actionId: string;
  readonly idempotencyKey: string;
  readonly scope: Scope;
  readonly actionType: ActionType;
  readonly level: ActionLevel;
  readonly deliveryStyle: DeliveryStyle;
  readonly target: string;
  readonly content: string;
  readonly replyToMessageId?: string;
  readonly proactive: boolean;
  readonly status: OutboxActionStatus;
  readonly externalMessageId?: string;
  readonly error?: string;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly sentAtMs?: number;
}

export interface ScopedEventStore {
  /**
   * Persists a unified event idempotently by platform eventId.
   * Returns true if inserted (first seen), false if duplicate.
   */
  recordEventIfNew(event: UnifiedEvent): Promise<boolean>;

  /**
   * Returns the latest event timestamp inside a scope.
   * Used by pre-send freshness checks to cancel stale proactive drafts.
   */
  getLatestEventTimeMs(scope: Scope): Promise<number | null>;

  /**
   * Lists persisted events strictly within the provided scope.
   * When `includeAllThreads` is true and `scope.threadId` is omitted, includes both main-chat and thread events.
   * When `recent` is true, returns the latest `limit` events in chronological (oldest -> newest) order.
   */
  listEventsByScope(
    scope: Scope,
    options?: {
      readonly sinceMs?: number;
      readonly limit?: number;
      readonly includeAllThreads?: boolean;
      readonly recent?: boolean;
    },
  ): Promise<UnifiedEvent[]>;
}

export interface WindowAndSchedulerStore {
  getWindow(windowKey: string): Promise<DiscussionWindow | null>;
  saveWindow(window: DiscussionWindow): Promise<void>;

  /**
   * Inserts or reschedules a pending task identified by `dedupeKey`.
   * Re-arms completed/cancelled tasks when a new event arrives for the same key.
   */
  upsertScheduledTask(input: {
    readonly taskId: string;
    readonly dedupeKey: string;
    readonly kind: ScheduledTaskKind;
    readonly scope: Scope;
    readonly runAtMs: number;
    readonly payloadJson?: string;
  }): Promise<ScheduledTask>;

  /**
   * Atomically claims pending tasks whose `runAtMs <= nowMs`.
   */
  claimDueTasks(nowMs: number, limit?: number): Promise<ScheduledTask[]>;

  markTaskDone(taskId: string): Promise<void>;
  cancelTaskByDedupeKey(dedupeKey: string): Promise<void>;
}

export interface DecisionTraceRecord {
  readonly traceId: string;
  readonly windowKey: string;
  readonly scope: Scope;
  readonly snapshotAtMs: number;
  readonly policySha256?: string;
  readonly eventIds: readonly string[];
  readonly triageOutcome: "escalate" | "observe" | "ignore";
  readonly triageStage: string;
  readonly triageReason: string;
  readonly triageModel?: string;
  readonly decisionOutcome: "act" | "observe" | "ignore";
  readonly decisionSummary?: string;
  readonly decisionModel?: string;
  readonly decisionFallback: boolean;
  readonly triagePayloadJson: string;
  readonly deliberationPayloadJson?: string;
  readonly gateVerdictsJson: string;
  readonly executionResultsJson: string;
  readonly recordedAtMs: number;
}

export interface DecisionTraceStore {
  recordTrace(trace: DecisionTraceRecord): Promise<void>;
  listTraces(options?: {
    readonly scope?: Scope;
    readonly limit?: number;
  }): Promise<DecisionTraceRecord[]>;
}

export interface ActionOutboxStore {
  createAction(record: OutboxActionRecord): Promise<void>;
  updateActionStatus(
    actionId: string,
    update: {
      readonly status: OutboxActionStatus;
      readonly updatedAtMs: number;
      readonly content?: string;
      readonly externalMessageId?: string;
      readonly error?: string;
      readonly sentAtMs?: number;
    },
  ): Promise<void>;
  getAction(actionId: string): Promise<OutboxActionRecord | null>;
  countProactiveSentSince(scope: Scope, sinceMs: number): Promise<number>;
  getLastSentActionInScope(scope: Scope): Promise<OutboxActionRecord | null>;
  listRecentSentActions(
    scope: Scope,
    limit?: number,
  ): Promise<OutboxActionRecord[]>;
  recordTokenUsage(input: {
    readonly scope: Scope;
    readonly model: string;
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly recordedAtMs: number;
  }): Promise<void>;
  getChatTokensUsedSince(scope: Scope, sinceMs: number): Promise<number>;
}
