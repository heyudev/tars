import type { Scope, UnifiedEvent } from "../types/primitives.js";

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
}
