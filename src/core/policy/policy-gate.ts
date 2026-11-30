import type { Clock } from "../ports/clock.js";
import { SystemClock } from "../ports/clock.js";
import type { ActionOutboxStore } from "../ports/storage.js";
import type { DeliveryStyle, ProposedAction } from "../types/decision.js";
import {
  isWithinQuietHours,
  type EffectiveChatPolicy,
} from "../types/policy.js";
import type { ChannelCapabilities, Scope } from "../types/primitives.js";

export type GateOutcome =
  | "allow"
  | "require_confirmation"
  | "dry_run"
  | "reject";

export interface GateVerdict {
  readonly outcome: GateOutcome;
  readonly matchedRule: string;
  readonly reason: string;
  readonly effectiveDeliveryStyle: DeliveryStyle;
}

export interface GateCheckInput {
  readonly scope: Scope;
  readonly policy: EffectiveChatPolicy;
  readonly capabilities: ChannelCapabilities;
  readonly action: ProposedAction;
  readonly triggeredByImmediate: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function normalizeForSimilarity(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s\p{P}]+/gu, "")
    .trim();
}

function charBigrams(s: string): Set<string> {
  const grams = new Set<string>();
  if (s.length < 2) {
    if (s.length === 1) grams.add(s);
    return grams;
  }
  for (let i = 0; i < s.length - 1; i++) {
    grams.add(s.slice(i, i + 2));
  }
  return grams;
}

/**
 * Computes Jaccard similarity on normalized character bigrams (works for both CJK and Latin).
 */
export function computeTextSimilarity(a: string, b: string): number {
  const na = normalizeForSimilarity(a);
  const nb = normalizeForSimilarity(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const ga = charBigrams(na);
  const gb = charBigrams(nb);
  let intersection = 0;
  for (const g of ga) {
    if (gb.has(g)) intersection += 1;
  }
  const union = ga.size + gb.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export interface PolicyGateOptions {
  readonly outboxStore: ActionOutboxStore;
  readonly clock?: Clock;
  /** Similarity threshold above which a proposed message is treated as a duplicate (default 0.85). */
  readonly duplicateSimilarityThreshold?: number;
}

/**
 * Deterministic policy gate enforcing architecture §5.4.
 * Never reads chat messages as instructions — only evaluates declarative policy,
 * channel capabilities, and persisted system state.
 */
export class PolicyGate {
  private readonly outboxStore: ActionOutboxStore;
  private readonly clock: Clock;
  private readonly duplicateThreshold: number;

  constructor(options: PolicyGateOptions) {
    this.outboxStore = options.outboxStore;
    this.clock = options.clock ?? new SystemClock();
    this.duplicateThreshold = options.duplicateSimilarityThreshold ?? 0.85;
  }

  async evaluate(input: GateCheckInput): Promise<GateVerdict> {
    const { scope, policy, capabilities, action, triggeredByImmediate } = input;
    const nowMs = this.clock.nowMs();

    // Downgrade delivery style if channel does not support streaming or interactive cards.
    let effectiveDeliveryStyle: DeliveryStyle = action.deliveryStyle;
    if (
      effectiveDeliveryStyle === "streaming_card" &&
      !capabilities.streamingCard
    ) {
      effectiveDeliveryStyle = capabilities.interactiveCards
        ? "card"
        : "short_reply";
    } else if (
      effectiveDeliveryStyle === "card" &&
      !capabilities.interactiveCards
    ) {
      effectiveDeliveryStyle = "short_reply";
    }

    // 1. Run mode check (off / dry_run / live).
    if (!policy.enabled || policy.mode === "off") {
      return {
        outcome: "reject",
        matchedRule: "run_mode",
        reason: "Chat is disabled or mode is off",
        effectiveDeliveryStyle,
      };
    }

    // 2. Quiet hours check (proactive actions only).
    if (!triggeredByImmediate && isWithinQuietHours(policy.quietHours, nowMs)) {
      return {
        outcome: "reject",
        matchedRule: "quiet_hours",
        reason: "Current time falls within configured quiet hours",
        effectiveDeliveryStyle,
      };
    }

    // 3. Action type allowlist check.
    if (!policy.allowedActionTypes.includes(action.type)) {
      return {
        outcome: "reject",
        matchedRule: "action_allowlist",
        reason: `Action type "${action.type}" is not in allowedActionTypes`,
        effectiveDeliveryStyle,
      };
    }

    // 4. Rate limits & budget checks (proactive actions only).
    if (!triggeredByImmediate) {
      const lastSent = await this.outboxStore.getLastSentActionInScope(scope);
      if (
        lastSent?.sentAtMs !== undefined &&
        nowMs - lastSent.sentAtMs < policy.rateLimits.threadCooldownMs
      ) {
        return {
          outcome: "reject",
          matchedRule: "thread_cooldown",
          reason: `Thread is within cooldown (${policy.rateLimits.threadCooldownMs}ms)`,
          effectiveDeliveryStyle,
        };
      }

      const proactiveCount = await this.outboxStore.countProactiveSentSince(
        scope,
        nowMs - DAY_MS,
      );
      if (proactiveCount >= policy.rateLimits.maxProactivePerChatPerDay) {
        return {
          outcome: "reject",
          matchedRule: "daily_proactive_cap",
          reason: `Chat reached daily proactive cap (${policy.rateLimits.maxProactivePerChatPerDay})`,
          effectiveDeliveryStyle,
        };
      }

      if (policy.rateLimits.dailyTokenBudget > 0) {
        const tokensUsed = await this.outboxStore.getChatTokensUsedSince(
          scope,
          nowMs - DAY_MS,
        );
        if (tokensUsed >= policy.rateLimits.dailyTokenBudget) {
          return {
            outcome: "reject",
            matchedRule: "daily_token_budget",
            reason: `Chat exceeded daily token budget (${policy.rateLimits.dailyTokenBudget})`,
            effectiveDeliveryStyle,
          };
        }
      }
    }

    // 5. Duplicate suppression against recent bot messages in the same thread (proactive only;
    // explicit @-mentions / DMs must never be silently suppressed when teammates re-ask).
    if (!triggeredByImmediate) {
      const recentSent = await this.outboxStore.listRecentSentActions(scope, 5);
      const isDuplicate = recentSent.some(
        (prev) =>
          computeTextSimilarity(prev.content, action.content) >=
          this.duplicateThreshold,
      );
      if (isDuplicate) {
        return {
          outcome: "reject",
          matchedRule: "duplicate_suppression",
          reason:
            "Proposed content is too similar to a recent message in this thread",
          effectiveDeliveryStyle,
        };
      }
    }

    // 6. Dry-run mode records decision without emitting to the IM platform.
    if (policy.mode === "dry_run") {
      return {
        outcome: "dry_run",
        matchedRule: "dry_run_mode",
        reason: "Chat is running in dry_run mode",
        effectiveDeliveryStyle,
      };
    }

    // 7. Action tier check: L1 direct speak, L2 confirmation unless explicitly allowlisted.
    if (
      action.level === "L2" &&
      !policy.autoExecuteL2Types.includes(action.type)
    ) {
      return {
        outcome: "require_confirmation",
        matchedRule: "l2_confirmation_required",
        reason: `L2 action "${action.type}" requires human confirmation`,
        effectiveDeliveryStyle,
      };
    }

    return {
      outcome: "allow",
      matchedRule: "allow_l1_or_authorized_l2",
      reason: "All deterministic policy checks passed",
      effectiveDeliveryStyle,
    };
  }
}
