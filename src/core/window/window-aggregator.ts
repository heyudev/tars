import type { Clock } from "../ports/clock.js";
import { SystemClock } from "../ports/clock.js";
import type {
  DiscussionWindow,
  ScheduledTask,
  ScopedEventStore,
  WindowAndSchedulerStore,
} from "../ports/storage.js";
import type { EffectiveChatPolicy } from "../types/policy.js";
import type { Scope, UnifiedEvent } from "../types/primitives.js";

export interface WindowScheduleResult {
  readonly window: DiscussionWindow;
  readonly task: ScheduledTask;
  readonly immediate: boolean;
}

export interface EvaluationSnapshot {
  readonly windowKey: string;
  readonly scope: Scope;
  readonly snapshotAtMs: number;
  readonly newEvents: readonly UnifiedEvent[];
  readonly recentContextEvents: readonly UnifiedEvent[];
  readonly triggeredByImmediate: boolean;
  readonly policy: EffectiveChatPolicy;
}

export function buildWindowKey(scope: Scope): string {
  return `${scope.workspaceId}:${scope.channel}:${scope.chatId}:${scope.threadId ?? "__main__"}`;
}

export function matchesHighPriorityKeywords(
  text: string | undefined,
  keywords: readonly string[],
): boolean {
  if (!text || keywords.length === 0) return false;
  const lower = text.toLowerCase();
  return keywords.some((kw) => lower.includes(kw.toLowerCase()));
}

export interface WindowAggregatorOptions {
  readonly eventStore: ScopedEventStore;
  readonly windowStore: WindowAndSchedulerStore;
  readonly clock?: Clock;
}

/**
 * Aggregates fragmented group messages into per-thread discussion windows with
 * silence-window debouncing, max-wait capping for heated chat, and immediate
 * bypass for @-mentions, DMs, or high-priority keywords.
 */
export class WindowAggregator {
  private readonly eventStore: ScopedEventStore;
  private readonly windowStore: WindowAndSchedulerStore;
  private readonly clock: Clock;

  constructor(options: WindowAggregatorOptions) {
    this.eventStore = options.eventStore;
    this.windowStore = options.windowStore;
    this.clock = options.clock ?? new SystemClock();
  }

  async onMessageEvent(
    event: UnifiedEvent,
    policy: EffectiveChatPolicy,
  ): Promise<WindowScheduleResult> {
    const windowKey = buildWindowKey(event.scope);
    const existing = await this.windowStore.getWindow(windowKey);
    const nowMs = this.clock.nowMs();

    const immediate =
      Boolean(event.mentionsBot) ||
      Boolean(event.isDirectMessage) ||
      matchesHighPriorityKeywords(event.text, policy.highPriorityKeywords);

    const isFreshWindow = !existing || existing.status === "evaluated";
    const firstEventAtMs = isFreshWindow
      ? event.occurredAtMs
      : existing.firstEventAtMs;
    const lastEventAtMs = Math.max(
      event.occurredAtMs,
      existing?.lastEventAtMs ?? event.occurredAtMs,
    );

    let nextEvalAtMs: number;
    if (immediate) {
      nextEvalAtMs = nowMs;
    } else {
      const silenceDeadline = lastEventAtMs + policy.debounce.silenceWindowMs;
      const maxWaitDeadline = firstEventAtMs + policy.debounce.maxWaitMs;
      nextEvalAtMs = Math.min(silenceDeadline, maxWaitDeadline);
    }

    const window: DiscussionWindow = {
      windowKey,
      scope: event.scope,
      firstEventAtMs,
      lastEventAtMs,
      nextEvalAtMs,
      lastEvaluatedAtMs: existing?.lastEvaluatedAtMs ?? null,
      status: "open",
    };

    await this.windowStore.saveWindow(window);

    const dedupeKey = `eval:${windowKey}`;
    const task = await this.windowStore.upsertScheduledTask({
      taskId: `task:${windowKey}:${nextEvalAtMs}`,
      dedupeKey,
      kind: "evaluate_window",
      scope: event.scope,
      runAtMs: nextEvalAtMs,
      payloadJson: JSON.stringify({ windowKey, immediate }),
    });

    return { window, task, immediate };
  }

  /**
   * Builds a strictly scope-isolated snapshot of unevaluated events + recent lookback
   * for triage and deliberation, advancing the window's `lastEvaluatedAtMs` watermark.
   */
  async prepareEvaluationSnapshot(
    windowKey: string,
    policy: EffectiveChatPolicy,
    options?: { readonly lookbackMs?: number; readonly maxEvents?: number },
  ): Promise<EvaluationSnapshot | null> {
    const window = await this.windowStore.getWindow(windowKey);
    if (!window) return null;

    const snapshotAtMs = this.clock.nowMs();
    const watermarkMs = window.lastEvaluatedAtMs ?? 0;
    const lookbackMs = options?.lookbackMs ?? 30 * 60 * 1000;
    const sinceMs = Math.max(0, window.firstEventAtMs - lookbackMs);

    const allEvents = await this.eventStore.listEventsByScope(window.scope, {
      sinceMs,
      limit: options?.maxEvents ?? 100,
    });

    const newEvents = allEvents.filter(
      (evt) => evt.occurredAtMs > watermarkMs,
    );
    const recentContextEvents = allEvents.filter(
      (evt) => evt.occurredAtMs <= watermarkMs,
    );

    const triggeredByImmediate = newEvents.some(
      (evt) =>
        Boolean(evt.mentionsBot) ||
        Boolean(evt.isDirectMessage) ||
        matchesHighPriorityKeywords(evt.text, policy.highPriorityKeywords),
    );

    const nextWatermark =
      newEvents.length > 0
        ? Math.max(...newEvents.map((e) => e.occurredAtMs))
        : window.lastEventAtMs;

    await this.windowStore.saveWindow({
      ...window,
      lastEvaluatedAtMs: nextWatermark,
      status: "evaluated",
    });

    return {
      windowKey,
      scope: window.scope,
      snapshotAtMs,
      newEvents,
      recentContextEvents,
      triggeredByImmediate,
      policy,
    };
  }
}
