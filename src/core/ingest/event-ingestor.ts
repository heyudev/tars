import type { CardActionAck } from "../ports/channel.js";
import type { Clock } from "../ports/clock.js";
import { SystemClock } from "../ports/clock.js";
import type { ScopedEventStore } from "../ports/storage.js";
import type { UnifiedEvent } from "../types/primitives.js";

export interface IngestResult {
  readonly accepted: boolean;
  readonly ack?: CardActionAck;
  readonly durationMs: number;
}

export interface EventIngestorOptions {
  readonly store: ScopedEventStore;
  readonly clock?: Clock;
  /**
   * Non-blocking downstream processor invoked strictly after durable deduplication.
   * Never awaited before acknowledging the IM platform event.
   */
  readonly onAcceptedEvent?: (event: UnifiedEvent) => Promise<void>;
  /**
   * Fast synchronous/sub-500ms handler for interactive card callbacks so Feishu's
   * 3-second callback deadline is never breached.
   */
  readonly onCardActionAck?: (
    event: UnifiedEvent,
  ) => Promise<CardActionAck | undefined> | CardActionAck | undefined;
  readonly onError?: (err: unknown, event: UnifiedEvent) => void;
}

const DEFAULT_CARD_ACTION_ACK: CardActionAck = {
  toast: {
    type: "info",
    content: "已收到操作，正在处理…",
  },
  immediateStatusText: "处理中…",
};

/**
 * Decouples platform event ingestion from downstream reasoning.
 * Guarantees idempotent persistence and immediate acknowledgement (< 3s Feishu limit).
 */
export class EventIngestor {
  private readonly store: ScopedEventStore;
  private readonly clock: Clock;
  private readonly onAcceptedEvent:
    | ((event: UnifiedEvent) => Promise<void>)
    | undefined;
  private readonly onCardActionAck:
    | ((
        event: UnifiedEvent,
      ) => Promise<CardActionAck | undefined> | CardActionAck | undefined)
    | undefined;
  private readonly onError:
    | ((err: unknown, event: UnifiedEvent) => void)
    | undefined;
  private readonly inflight = new Set<Promise<void>>();

  constructor(options: EventIngestorOptions) {
    this.store = options.store;
    this.clock = options.clock ?? new SystemClock();
    this.onAcceptedEvent = options.onAcceptedEvent;
    this.onCardActionAck = options.onCardActionAck;
    this.onError = options.onError;
  }

  async handleEvent(event: UnifiedEvent): Promise<IngestResult> {
    const startMs = this.clock.nowMs();
    const accepted = await this.store.recordEventIfNew(event);

    if (!accepted) {
      return {
        accepted: false,
        durationMs: Math.max(0, this.clock.nowMs() - startMs),
      };
    }

    let ack: CardActionAck | undefined;
    if (event.kind === "card.action") {
      ack = this.onCardActionAck
        ? ((await this.onCardActionAck(event)) ?? DEFAULT_CARD_ACTION_ACK)
        : DEFAULT_CARD_ACTION_ACK;
    }

    if (this.onAcceptedEvent) {
      const handler = this.onAcceptedEvent;
      const task = new Promise<void>((resolve) => {
        queueMicrotask(() => {
          void handler(event)
            .catch((err: unknown) => {
              this.onError?.(err, event);
            })
            .finally(() => {
              this.inflight.delete(task);
              resolve();
            });
        });
      });
      this.inflight.add(task);
    }

    const durationMs = Math.max(0, this.clock.nowMs() - startMs);
    return ack !== undefined
      ? { accepted: true, ack, durationMs }
      : { accepted: true, durationMs };
  }

  /**
   * Waits for all asynchronously dispatched downstream handlers to settle.
   * Used for graceful shutdown and deterministic testing.
   */
  async flushPending(): Promise<void> {
    while (this.inflight.size > 0) {
      await Promise.all([...this.inflight]);
    }
  }
}
